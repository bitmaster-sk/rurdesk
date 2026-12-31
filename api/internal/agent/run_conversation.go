package agent

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/githost"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/rs/zerolog/log"
)

// ConversationRun is a run whose turns answer the owner of a conversation.
type ConversationRun interface {
	RunKind
	// Stop ends the owner's active turn idTask.
	Stop(ctx context.Context, run *model.AgentRun, idTask int64) error
	// StopQueued ends the turn that waits in the queue.
	StopQueued(ctx context.Context, run *model.AgentRun) error
}

// turnRules is what differs between the kinds of conversation.
type turnRules interface {
	stage() string
	// result maps complete_stage to the message it stores; an error leaves the turn open.
	result(body *model.CompleteStageReq) (*turnResult, error)
	// beginTurn records on the task what the turn is for, before the task becomes active.
	beginTurn(ctx context.Context, conversation *model.AgentConversation, task *model.AgentTask) error
	// repeatTurn makes the retry of a lost turn the same kind of turn.
	repeatTurn(ctx context.Context, lost, retry *model.AgentTask) error
	// settleTurn settles what the owner asked for besides messages and tells whether that needs
	// another turn.
	settleTurn(ctx context.Context, conversation *model.AgentConversation, task *model.AgentTask) (bool, error)
	// dropRequests forgets what the owner asked for besides messages.
	dropRequests(ctx context.Context, conversation *model.AgentConversation) error
	// readableProjects lists the projects a turn may read now.
	readableProjects(ctx context.Context, conversation *model.AgentConversation) ([]int64, error)
	// addContext adds what the agent gets besides the history, the agent and the model.
	addContext(ctx context.Context, turn *conversationPayload) error
}

// turnResult is the agent message a finished turn stores.
type turnResult struct {
	kind string
}

// conversationRun is the run of a conversation. Each turn is a task: an answer becomes an agent
// message, a failed turn an error message or a retry. A turn never fails its run, and every notice
// goes to the conversation owner only.
type conversationRun struct {
	*runCommon
	rules turnRules
}

// Complete records complete_stage for a turn: output_submitted stores the answer,
// errored ends the turn with an error message. A task that is no longer active is a no-op. The
// turn's thinking is compacted before the reply goes out, so the notice tells whether the reply
// has thinking even when only the tail is kept.
func (r *conversationRun) Complete(ctx context.Context, run *model.AgentRun, task *model.AgentTask, body *model.CompleteStageReq) (model.CompleteStageRes, error) {
	unchanged := model.CompleteStageRes{IdTask: task.IdTask, Status: task.Status, NextPhase: run.Phase}
	if body.Outcome == constants.StageOutcomeErrored {
		if task.Status != constants.TaskStatusActive {
			return unchanged, nil
		}
		if err := r.taskRepo.SetResultAndStats(ctx, task.IdTask, nil, body.TokensUsed, body.DurationMs, body.ToolCallsCount); err != nil {
			return model.CompleteStageRes{}, err
		}
		reason, detail := "agent_reported_error", ""
		if body.ErrorReason != nil && *body.ErrorReason != "" {
			reason = *body.ErrorReason
		}
		if body.ErrorDetail != nil {
			detail = *body.ErrorDetail
		}
		nextPhase, err := r.fail(ctx, run, task, turnFailure{reason: reason, detail: detail})
		if err != nil {
			return model.CompleteStageRes{}, err
		}
		r.thinking.Compact(ctx, task.IdTask)
		return model.CompleteStageRes{IdTask: task.IdTask, Status: constants.TaskStatusFailed, NextPhase: nextPhase}, nil
	}

	if body.Outcome != constants.StageOutcomeOutputSubmitted {
		return model.CompleteStageRes{}, errs.ErrBadRequest.WithMessage(fmt.Sprintf("a chat turn ends with output_submitted or errored, got %s", body.Outcome))
	}
	if body.Message == "" {
		return model.CompleteStageRes{}, errs.ErrBadRequest.WithMessage("message is required: it is the reply shown in the conversation")
	}
	result, err := r.rules.result(body)
	if err != nil {
		return model.CompleteStageRes{}, err
	}
	if task.Status != constants.TaskStatusActive {
		return unchanged, nil
	}

	var message *model.AgentConversationMessage
	var idOwner int64
	nextPhase := run.Phase
	err = extctx.RunInTx(ctx, r.pool, func(ctx context.Context) error {
		// Lock the conversation first, as every turn transaction does, to avoid deadlock.
		conversation, err := r.conversationRepo.LoadConversationByRunForUpdate(ctx, run.IdRun)
		if err != nil {
			return err
		}
		if conversation == nil {
			nextPhase = constants.PhaseCancelled
			return r.cancelOrphan(ctx, run.IdRun)
		}
		if _, err := r.taskRepo.TransitionStatus(ctx, task.IdTask, constants.TaskStatusActive, constants.TaskStatusCompleted); err != nil {
			if errors.Is(err, repository.ErrTaskStatusMismatch) {
				// A concurrent completion (gateway and MCP tool) won the task.
				return nil
			}
			return err
		}
		if err := r.taskRepo.SetResultAndStats(ctx, task.IdTask, nil, body.TokensUsed, body.DurationMs, body.ToolCallsCount); err != nil {
			return err
		}
		message, err = r.conversationRepo.InsertMessage(ctx, conversation.IdConversation,
			constants.ConversationAuthorAgent, result.kind, body.Message, &run.IdUserAgent, &task.IdTask)
		if err != nil {
			return err
		}
		idOwner = conversation.IdUser
		nextPhase, err = r.endTurn(ctx, run.IdRun, conversation, task)
		return err
	})
	if err != nil {
		return model.CompleteStageRes{}, err
	}
	r.thinking.Compact(ctx, task.IdTask)
	if nextPhase == constants.PhaseCancelled && message == nil {
		return model.CompleteStageRes{IdTask: task.IdTask, Status: constants.TaskStatusCancelled, NextPhase: nextPhase}, nil
	}
	if message == nil {
		return unchanged, nil
	}
	// The tail of an unpersisted turn reaches the task only at compaction.
	if compacted, err := r.conversationRepo.LoadMessage(ctx, message.IdConversation, message.IdMessage); err == nil && compacted != nil {
		message = compacted
	}
	r.notifyOwner(ctx, idOwner, message)
	return model.CompleteStageRes{IdTask: task.IdTask, Status: constants.TaskStatusCompleted, NextPhase: nextPhase}, nil
}

// NextTask returns the pending turn or a new one; nothing for a run the owner stopped meanwhile.
func (r *conversationRun) NextTask(ctx context.Context, run *model.AgentRun, tasks []*model.AgentTask) (*model.AgentTask, error) {
	if run.Phase != constants.PhaseQueued && run.Phase != constants.PhaseInProgress {
		return nil, nil
	}
	if pending := latestPendingTask(tasks); pending != nil {
		return pending, nil
	}
	return r.taskRepo.Insert(ctx, run.IdRun, run.IdUserAgent, r.rules.stage(), ResolveNextAttemptNo(tasks, r.rules.stage()))
}

// Activate starts a turn's attempt: under the conversation and run locks it binds a fresh run
// token to the run and fixes what the turn is for before the task becomes active. No run snapshot is
// broadcast, as the run is private to its owner. A run whose conversation is gone is cancelled
// and not dispatched.
func (r *conversationRun) Activate(ctx context.Context, run *model.AgentRun, task *model.AgentTask) (*Dispatch, error) {
	rawToken, hash, err := MintRunToken()
	if err != nil {
		return nil, err
	}
	var active *model.AgentTask
	var running *model.AgentRun
	isOrphaned := false
	err = extctx.RunInTx(ctx, r.pool, func(ctx context.Context) error {
		conversation, err := r.conversationRepo.LoadConversationByRunForUpdate(ctx, run.IdRun)
		if err != nil {
			return err
		}
		if conversation == nil {
			isOrphaned = true
			return r.cancelOrphan(ctx, run.IdRun)
		}
		running, err = r.runRepo.LoadByIdForUpdate(ctx, run.IdRun)
		if err != nil {
			return err
		}
		if err := r.runRepo.SetRunToken(ctx, run.IdRun, hash, time.Now().Add(constants.RunTokenLifetime)); err != nil {
			return err
		}
		if err := r.rules.beginTurn(ctx, conversation, task); err != nil {
			return err
		}
		active, err = r.taskRepo.TransitionStatus(ctx, task.IdTask, constants.TaskStatusPending, constants.TaskStatusActive)
		if err != nil {
			return err
		}
		if running.Phase == constants.PhaseQueued {
			running, err = r.runRepo.TransitionPhase(ctx, run.IdRun, constants.PhaseQueued, constants.PhaseInProgress,
				constants.ActorTypeSystem, nil, "dispatch chat turn")
		}
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("activating turn %d: %w", task.IdTask, err)
	}
	if isOrphaned {
		log.Warn().Int64("idRun", run.IdRun).Msg("run without a conversation cancelled")
		return nil, nil
	}
	return &Dispatch{Run: running, Task: active, RunToken: rawToken}, nil
}

// Payload carries the conversation as history and the turn's run token.
func (r *conversationRun) Payload(ctx context.Context, dispatch *Dispatch) (map[string]any, []*model.AgentRunWikiRead, error) {
	payload, err := r.buildConversationPayload(ctx, dispatch.Run, dispatch.Task, dispatch.RunToken)
	return payload, nil, err
}

// cancelOrphan cancels a run whose conversation is gone: expires its token and cancels its
// open turns. Call it inside a transaction.
func (r *conversationRun) cancelOrphan(ctx context.Context, idRun int64) error {
	locked, err := r.runRepo.LoadByIdForUpdate(ctx, idRun)
	if err != nil {
		return err
	}
	if err := r.runRepo.ExpireRunToken(ctx, idRun); err != nil {
		return err
	}
	if _, err := r.taskRepo.CancelNonTerminalForRun(ctx, idRun); err != nil {
		return err
	}
	if constants.TerminalPhases[locked.Phase] {
		return nil
	}
	_, err = r.runRepo.TransitionPhase(ctx, idRun, locked.Phase, constants.PhaseCancelled,
		constants.ActorTypeSystem, nil, "conversation deleted")
	return err
}

// turnFailure describes how a turn ends in error: isFailedAccepted lets a task already failed by
// sweep or gateway restart end its turn, taskReason replaces the task's error reason when set.
type turnFailure struct {
	reason           string
	detail           string
	isFailedAccepted bool
	taskReason       string
}

// fail ends the turn of a task with a system error message whose body is the reason code. No-op for
// a task that is no longer active, unless the failure accepts a failed one, or no longer the run's
// latest attempt; returns the run's next phase.
func (r *conversationRun) fail(ctx context.Context, run *model.AgentRun, task *model.AgentTask, failure turnFailure) (string, error) {
	var message *model.AgentConversationMessage
	var idOwner int64
	nextPhase := run.Phase
	err := extctx.RunInTx(ctx, r.pool, func(ctx context.Context) error {
		conversation, err := r.conversationRepo.LoadConversationByRunForUpdate(ctx, run.IdRun)
		if err != nil {
			return err
		}
		if conversation == nil {
			nextPhase = constants.PhaseCancelled
			return r.cancelOrphan(ctx, run.IdRun)
		}
		// The run lock orders this against a re-queue inserting a newer attempt.
		if _, err := r.runRepo.LoadByIdForUpdate(ctx, run.IdRun); err != nil {
			return err
		}
		tasks, err := r.taskRepo.LoadByRun(ctx, run.IdRun)
		if err != nil {
			return err
		}
		latest := latestTurn(tasks)
		if latest == nil || latest.IdTask != task.IdTask {
			return nil
		}
		isFailed, err := r.failTask(ctx, latest, failure)
		if err != nil || !isFailed {
			return err
		}
		message, err = r.conversationRepo.InsertMessage(ctx, conversation.IdConversation,
			constants.ConversationAuthorSystem, constants.ConversationMessageError, failure.reason, nil, &task.IdTask)
		if err != nil {
			return err
		}
		idOwner = conversation.IdUser
		nextPhase, err = r.endTurn(ctx, run.IdRun, conversation, latest)
		return err
	})
	if err != nil {
		return "", fmt.Errorf("failing turn %d: %w", task.IdTask, err)
	}
	r.notifyOwner(ctx, idOwner, message)
	return nextPhase, nil
}

// Stop ends the owner's active turn idTask: the task is cancelled, a system message of kind cancelled
// closes the turn and the run parks as after any other turn. Returns ErrAgentConversationNotAnswering
// when idTask is not the run's active latest turn.
func (r *conversationRun) Stop(ctx context.Context, run *model.AgentRun, idTask int64) error {
	var message *model.AgentConversationMessage
	var idOwner int64
	err := extctx.RunInTx(ctx, r.pool, func(ctx context.Context) error {
		conversation, err := r.conversationRepo.LoadConversationByRunForUpdate(ctx, run.IdRun)
		if err != nil {
			return err
		}
		if conversation == nil {
			return errs.ErrAgentConversationNotAnswering
		}
		if _, err := r.runRepo.LoadByIdForUpdate(ctx, run.IdRun); err != nil {
			return err
		}
		tasks, err := r.taskRepo.LoadByRun(ctx, run.IdRun)
		if err != nil {
			return err
		}
		latest := latestTurn(tasks)
		if latest == nil || latest.IdTask != idTask || latest.Status != constants.TaskStatusActive {
			return errs.ErrAgentConversationNotAnswering
		}
		if _, err := r.taskRepo.TransitionStatus(ctx, idTask, constants.TaskStatusActive, constants.TaskStatusCancelled); err != nil {
			if errors.Is(err, repository.ErrTaskStatusMismatch) {
				return errs.ErrAgentConversationNotAnswering
			}
			return err
		}
		message, err = r.conversationRepo.InsertMessage(ctx, conversation.IdConversation,
			constants.ConversationAuthorSystem, constants.ConversationMessageCancelled, constants.ChatTurnStoppedBody, nil, &idTask)
		if err != nil {
			return err
		}
		idOwner = conversation.IdUser
		_, err = r.endTurn(ctx, run.IdRun, conversation, latest)
		return err
	})
	if err != nil {
		return err
	}
	r.thinking.Compact(ctx, idTask)
	r.notifyOwner(ctx, idOwner, message)
	return nil
}

// StopQueued ends the waiting turn: a system message of kind cancelled closes it and the run parks,
// whatever the owner wrote before. Returns ErrAgentConversationNotAnswering when the turn has started
// or none waits.
func (r *conversationRun) StopQueued(ctx context.Context, run *model.AgentRun) error {
	var message *model.AgentConversationMessage
	var idOwner int64
	err := extctx.RunInTx(ctx, r.pool, func(ctx context.Context) error {
		conversation, err := r.conversationRepo.LoadConversationByRunForUpdate(ctx, run.IdRun)
		if err != nil {
			return err
		}
		if conversation == nil {
			return errs.ErrAgentConversationNotAnswering
		}
		locked, err := r.runRepo.LoadByIdForUpdate(ctx, run.IdRun)
		if err != nil {
			return err
		}
		if locked.Phase != constants.PhaseQueued {
			return errs.ErrAgentConversationNotAnswering
		}
		if _, err := r.taskRepo.CancelNonTerminalForRun(ctx, run.IdRun); err != nil {
			return err
		}
		if err := r.rules.dropRequests(ctx, conversation); err != nil {
			return err
		}
		message, err = r.conversationRepo.InsertMessage(ctx, conversation.IdConversation,
			constants.ConversationAuthorSystem, constants.ConversationMessageCancelled, constants.ChatTurnStoppedBody, nil, nil)
		if err != nil {
			return err
		}
		idOwner = conversation.IdUser
		_, err = r.runRepo.TransitionPhase(ctx, run.IdRun, constants.PhaseQueued, constants.PhaseAwaitingInput,
			constants.ActorTypeUser, &idOwner, "queued chat turn stopped")
		return err
	})
	if err != nil {
		return err
	}
	r.notifyOwner(ctx, idOwner, message)
	return nil
}

// failTask reports whether the task ends failed: an active task fails, an already failed one only
// when the failure allows it, a completed or cancelled one never.
func (r *conversationRun) failTask(ctx context.Context, task *model.AgentTask, failure turnFailure) (bool, error) {
	_, err := r.taskRepo.TransitionStatus(ctx, task.IdTask, constants.TaskStatusActive, constants.TaskStatusFailed)
	switch {
	case err == nil:
		return true, r.taskRepo.SetError(ctx, task.IdTask, cmp.Or(failure.taskReason, failure.reason), failure.detail)
	case !errors.Is(err, repository.ErrTaskStatusMismatch):
		return false, err
	case !failure.isFailedAccepted || task.Status != constants.TaskStatusFailed:
		return false, nil
	case failure.taskReason != "":
		return true, r.taskRepo.SetError(ctx, task.IdTask, failure.taskReason, failure.detail)
	default:
		return true, nil
	}
}

// Interrupt never fails the conversation. A turn the gateway lost on restart is re-queued; any other
// lost turn ends with an error message. An attempt a newer one superseded is left as it is.
func (r *conversationRun) Interrupt(ctx context.Context, run *model.AgentRun, task *model.AgentTask, reason InterruptReason, detail string) error {
	if reason == InterruptGatewayRestart {
		tasks, err := r.taskRepo.LoadByRun(ctx, run.IdRun)
		if err != nil {
			return err
		}
		latest := latestTurn(tasks)
		if latest == nil || latest.IdTask != task.IdTask {
			return nil
		}
		return r.requeueAfterRestart(ctx, run, tasks, latest)
	}
	_, err := r.fail(ctx, run, task, turnFailure{reason: string(reason), detail: detail, isFailedAccepted: reason.isTaskFailedByCaller()})
	return err
}

// requeueAfterRestart re-queues a turn the gateway lost on restart, until ChatTurnMaxRestarts
// restarts in a row hit it; then the turn ends with an error message and its last attempt is marked exhausted.
func (r *conversationRun) requeueAfterRestart(ctx context.Context, run *model.AgentRun, tasks []*model.AgentTask, latest *model.AgentTask) error {
	idRun := run.IdRun
	if consecutiveRestarts(tasks) >= constants.ChatTurnMaxRestarts {
		_, err := r.fail(ctx, run, latest, turnFailure{
			reason:           constants.FailReasonGatewayRestart,
			isFailedAccepted: true,
			taskReason:       constants.FailReasonGatewayRestartExhausted,
		})
		return err
	}
	var retry *model.AgentTask
	err := extctx.RunInTx(ctx, r.pool, func(ctx context.Context) error {
		locked, err := r.runRepo.LoadByIdForUpdate(ctx, idRun)
		if err != nil {
			return err
		}
		if locked.Phase != constants.PhaseInProgress {
			return nil
		}
		if err := r.runRepo.ExpireRunToken(ctx, idRun); err != nil {
			return err
		}
		retry, err = r.taskRepo.Insert(ctx, idRun, locked.IdUserAgent, r.rules.stage(),
			ResolveNextAttemptNo(tasks, r.rules.stage()))
		if err != nil {
			return err
		}
		if err := r.rules.repeatTurn(ctx, latest, retry); err != nil {
			return err
		}
		_, err = r.runRepo.TransitionPhase(ctx, idRun, locked.Phase, constants.PhaseQueued,
			constants.ActorTypeSystem, nil, constants.FailReasonGatewayRestart)
		return err
	})
	if err != nil || retry == nil {
		return err
	}
	conversation, err := r.conversationRepo.LoadConversationByRun(ctx, idRun)
	if err != nil || conversation == nil {
		return err
	}
	r.notifyTurn(ctx, conversation, retry.IdTask)
	return nil
}

// ApplyReport ignores the report: the turn has nothing beyond its stats.
func (r *conversationRun) ApplyReport(context.Context, *model.AgentRun, *model.AgentTask, *TaskReport) error {
	return nil
}

// ApplyPrStatus fails: a conversation opens no PR.
func (r *conversationRun) ApplyPrStatus(_ context.Context, run *model.AgentRun, _ *githost.Status) (*model.Issue, error) {
	return nil, fmt.Errorf("conversation run %d: %w", run.IdRun, errRunHasNoPr)
}

// SendFeedback refuses: a turn answers each message on its own.
func (r *conversationRun) SendFeedback(context.Context, *model.AgentRun, int64) (*model.AgentRun, error) {
	return nil, errs.ErrRunNotAwaitingFeedback
}

// Scope is read-only and covers the projects the conversation may read. A run without its
// conversation, or whose owner is gone or disabled, has none.
func (r *conversationRun) Scope(ctx context.Context, run *model.AgentRun) (*extctx.RunScope, error) {
	conversation, err := r.conversationRepo.LoadConversationByRun(ctx, run.IdRun)
	if err != nil {
		return nil, fmt.Errorf("loading conversation of run %d: %w", run.IdRun, err)
	}
	if conversation == nil || conversation.IdUserAgent != run.IdUserAgent {
		return nil, nil
	}
	owner, err := loadActiveUser(ctx, r.userRepo, conversation.IdUser)
	if err != nil || owner == nil {
		return nil, err
	}
	idsProject, err := r.rules.readableProjects(ctx, conversation)
	if err != nil {
		return nil, fmt.Errorf("resolving projects of conversation %d: %w", conversation.IdConversation, err)
	}
	return &extctx.RunScope{IdRun: run.IdRun, IdsProject: idsProject, MaxRole: model.RoleViewer}, nil
}

// Audience is the conversation owner alone; nobody when the conversation is gone.
func (r *conversationRun) Audience(ctx context.Context, run *model.AgentRun) ([]int64, error) {
	conversation, err := r.conversationRepo.LoadConversationByRun(ctx, run.IdRun)
	if err != nil || conversation == nil || conversation.IdUser == 0 {
		return nil, err
	}
	return []int64{conversation.IdUser}, nil
}

// endTurn retires the turn's token, settles what the owner asked for and parks the run: queued
// when that needs another turn or the owner wrote after the turn started, else awaiting_input.
// A cancelled run stays cancelled.
func (r *conversationRun) endTurn(ctx context.Context, idRun int64, conversation *model.AgentConversation, task *model.AgentTask) (string, error) {
	if err := r.runRepo.ExpireRunToken(ctx, idRun); err != nil {
		return "", err
	}
	isNextDue, err := r.rules.settleTurn(ctx, conversation, task)
	if err != nil {
		return "", err
	}
	locked, err := r.runRepo.LoadByIdForUpdate(ctx, idRun)
	if err != nil {
		return "", err
	}
	if constants.TerminalPhases[locked.Phase] {
		return locked.Phase, nil
	}
	since := task.CreatedAt
	if task.StartedAt != nil {
		since = *task.StartedAt
	}
	hasNewMessage, err := r.conversationRepo.HasUserMessageSince(ctx, conversation.IdConversation, since)
	if err != nil {
		return "", err
	}
	nextPhase := constants.PhaseAwaitingInput
	if hasNewMessage || isNextDue {
		nextPhase = constants.PhaseQueued
	}
	if locked.Phase == nextPhase {
		return nextPhase, nil
	}
	if _, err := r.runRepo.TransitionPhase(ctx, idRun, locked.Phase, nextPhase, constants.ActorTypeSystem, nil, "chat turn ended"); err != nil {
		return "", err
	}
	return nextPhase, nil
}

// Started tells the owner that the agent took up the turn, so the conversation shows the agent
// answering before its first thinking arrives.
func (r *conversationRun) Started(ctx context.Context, dispatch *Dispatch) {
	run, task := dispatch.Run, dispatch.Task
	conversation, err := r.conversationRepo.LoadConversationByRun(ctx, run.IdRun)
	if err != nil {
		log.Warn().Err(err).Int64("idRun", run.IdRun).Msg("loading the conversation of a started turn")
		return
	}
	if conversation == nil {
		return
	}
	r.notifyTurn(ctx, conversation, task.IdTask)
}

// notifyTurn tells the owner that the turn runs or waits in the queue.
func (r *conversationRun) notifyTurn(ctx context.Context, conversation *model.AgentConversation, idTask int64) {
	r.notifier.Send(&notify.Notice{
		IdsUser: []int64{conversation.IdUser},
		Subject: notify.SubjectAgentConversationTurn,
		Action:  notify.ActionUpdate,
		Payload: &model.AgentConversationTurnNotice{
			IdConversation:         conversation.IdConversation,
			IdTask:                 idTask,
			AgentConversationState: r.noticeState(ctx, conversation.IdConversation),
		},
	})
}

// notifyOwner tells the owner about a new message; without an owner nothing is sent, as an
// unaddressed notice would reach every session.
func (r *conversationRun) notifyOwner(ctx context.Context, idOwner int64, message *model.AgentConversationMessage) {
	if idOwner == 0 || message == nil {
		return
	}
	source := ""
	if message.Author == constants.ConversationAuthorAgent {
		source = "agent"
	}
	r.notifier.Send(&notify.Notice{
		IdsUser: []int64{idOwner},
		Subject: notify.SubjectAgentConversation,
		Action:  notify.ActionCreate,
		Payload: &model.AgentConversationMessageNotice{
			AgentConversationMessage: message,
			AgentConversationState:   r.noticeState(ctx, message.IdConversation),
		},
		Source: source,
	})
}

// noticeState returns nil when the state cannot be loaded; the notice then goes out without it.
func (r *conversationRun) noticeState(ctx context.Context, idConversation int64) *model.AgentConversationState {
	state, err := r.conversations.LoadState(ctx, idConversation)
	if err != nil {
		log.Warn().Err(err).Int64("idConversation", idConversation).Msg("loading the state of a conversation for a notice")
		return nil
	}
	return state
}

func latestTurn(tasks []*model.AgentTask) *model.AgentTask {
	var latest *model.AgentTask
	for _, task := range tasks {
		if latest == nil || task.IdTask > latest.IdTask {
			latest = task
		}
	}
	return latest
}

// consecutiveRestarts counts the run's newest tasks failed by a gateway restart in a row; a
// completed or otherwise failed attempt, or an exhausted one, breaks the chain.
func consecutiveRestarts(tasks []*model.AgentTask) int {
	newestFirst := slices.Clone(tasks)
	slices.SortFunc(newestFirst, func(left, right *model.AgentTask) int {
		return cmp.Compare(right.IdTask, left.IdTask)
	})
	count := 0
	for _, task := range newestFirst {
		if task.Status != constants.TaskStatusFailed || task.ErrorReason == nil ||
			*task.ErrorReason != constants.FailReasonGatewayRestart {
			break
		}
		count++
	}
	return count
}
