package agent

import (
	"context"
	"errors"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

// ChatRun is the run of an agent chat, the conversation that may see the code of its main project.
type ChatRun struct {
	*conversationRun
}

func newChatRun(common *runCommon) *ChatRun {
	return &ChatRun{conversationRun: &conversationRun{runCommon: common, rules: &chatRules{runCommon: common}}}
}

type chatRules struct {
	*runCommon
}

func (r *chatRules) stage() string { return constants.StageChat }

func (r *chatRules) result(body *model.CompleteStageReq) (*turnResult, error) {
	switch body.MessageKind {
	case constants.ChatMessageKindReply:
		return &turnResult{kind: constants.ConversationMessageText}, nil
	case constants.ChatMessageKindTaskDraft:
		return &turnResult{kind: constants.ConversationMessageTaskDraft}, nil
	default:
		return nil, errs.ErrBadRequest.WithMessage(fmt.Sprintf("unknown messageKind %q for a chat turn, use %s or %s",
			body.MessageKind, constants.ChatMessageKindReply, constants.ChatMessageKindTaskDraft))
	}
}

// beginTurn fixes the turn's mode: a task draft when the owner asked for one, else a reply.
func (r *chatRules) beginTurn(ctx context.Context, conversation *model.AgentConversation, task *model.AgentTask) error {
	mode := constants.ChatModeReply
	if conversation.TaskDraftRequest != nil && *conversation.TaskDraftRequest == constants.TaskDraftNextTurn {
		mode = constants.ChatModeTaskDraft
	}
	_, err := r.taskRepo.SetChatMode(ctx, task.IdTask, mode)
	return err
}

func (r *chatRules) repeatTurn(ctx context.Context, lost, retry *model.AgentTask) error {
	if lost.ChatMode == nil {
		return nil
	}
	_, err := r.taskRepo.SetChatMode(ctx, retry.IdTask, *lost.ChatMode)
	return err
}

// settleTurn clears the task draft request after a draft turn and makes a waiting one due next.
func (r *chatRules) settleTurn(ctx context.Context, conversation *model.AgentConversation, task *model.AgentTask) (bool, error) {
	request, idQuoted := conversation.TaskDraftRequest, conversation.IdTaskDraftMessage
	switch {
	case task.ChatMode != nil && *task.ChatMode == constants.ChatModeTaskDraft:
		request, idQuoted = nil, nil
	case request != nil && *request == constants.TaskDraftAfterTurn:
		next := constants.TaskDraftNextTurn
		request = &next
	}
	if !equalStringPtr(request, conversation.TaskDraftRequest) {
		if err := r.conversationRepo.SetTaskDraftRequest(ctx, conversation.IdConversation, request, idQuoted); err != nil {
			return false, err
		}
	}
	return request != nil, nil
}

func (r *chatRules) dropRequests(ctx context.Context, conversation *model.AgentConversation) error {
	if conversation.TaskDraftRequest == nil {
		return nil
	}
	return r.conversationRepo.SetTaskDraftRequest(ctx, conversation.IdConversation, nil, nil)
}

func (r *chatRules) readableProjects(ctx context.Context, conversation *model.AgentConversation) ([]int64, error) {
	return r.conversations.LoadReadableProjects(ctx, conversation)
}

// addContext adds the chat's mode and projects. The main project goes with its repository when it has
// a git integration; a chat without one runs in a scratch directory.
func (r *chatRules) addContext(ctx context.Context, turn *conversationPayload) error {
	run, conversation := turn.run, turn.conversation
	if conversation.IdProject != nil && run.IdProject != *conversation.IdProject {
		if err := r.runRepo.SetChatProject(ctx, run.IdRun, *conversation.IdProject); err != nil {
			return err
		}
		run.IdProject = *conversation.IdProject
	}
	mode := constants.ChatModeReply
	if turn.task.ChatMode != nil {
		mode = *turn.task.ChatMode
	}
	projects, err := r.chatProjects(ctx, conversation)
	if err != nil {
		return err
	}
	chat := map[string]any{
		"idConversation": conversation.IdConversation,
		"mode":           mode,
		"projects":       projects,
		"headCommit":     conversation.HeadCommit,
	}
	if mode == constants.ChatModeTaskDraft && conversation.IdTaskDraftMessage != nil {
		quoted, err := r.conversationRepo.LoadMessage(ctx, conversation.IdConversation, *conversation.IdTaskDraftMessage)
		if err != nil {
			return err
		}
		if quoted != nil {
			chat["draftFromMessage"] = map[string]any{"idMessage": quoted.IdMessage, "body": quoted.Body}
		}
	}
	turn.bundle["chat"] = chat
	if conversation.IdProject == nil {
		return nil
	}
	project, err := r.projectRepo.LoadProject(ctx, *conversation.IdProject)
	if err != nil {
		return fmt.Errorf("loading project: %w", err)
	}
	turn.bundle["project"] = project
	repo, err := r.agentRunGitRepo(ctx, run)
	if errors.Is(err, ErrProjectHasNoGitIntegration) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("resolving the chat repo: %w", err)
	}
	turn.payload["repo"] = repo
	return nil
}

// chatProject is a project the turn may read; IsMain marks the one whose
// repository the agent sees.
type chatProject struct {
	IdProject int64  `json:"idProject"`
	Name      string `json:"name"`
	IsMain    bool   `json:"isMain"`
}

// chatProjects lists the projects the turn may read, recomputed now.
func (r *chatRules) chatProjects(ctx context.Context, conversation *model.AgentConversation) ([]chatProject, error) {
	idsProject, err := r.conversations.LoadReadableProjects(ctx, conversation)
	if err != nil {
		return nil, err
	}
	projects := make([]chatProject, 0, len(idsProject))
	for _, idProject := range idsProject {
		project, err := r.projectRepo.LoadProject(ctx, idProject)
		if err != nil {
			return nil, fmt.Errorf("loading project %d: %w", idProject, err)
		}
		projects = append(projects, chatProject{
			IdProject: idProject,
			Name:      project.Name,
			IsMain:    conversation.IdProject != nil && *conversation.IdProject == idProject,
		})
	}
	return projects, nil
}

func equalStringPtr(left, right *string) bool {
	if left == nil || right == nil {
		return left == right
	}
	return *left == *right
}

// ApplyReport stores the commit the turn's worktree is at; a changed commit after the first tells
// the owner with a code_refreshed message.
func (r *ChatRun) ApplyReport(ctx context.Context, run *model.AgentRun, task *model.AgentTask, report *TaskReport) error {
	if report.HeadCommit == "" {
		return nil
	}
	headCommit, idTask := report.HeadCommit, task.IdTask
	var message *model.AgentConversationMessage
	var idOwner int64
	err := extctx.RunInTx(ctx, r.pool, func(ctx context.Context) error {
		conversation, err := r.conversationRepo.LoadConversationByRunForUpdate(ctx, run.IdRun)
		if err != nil || conversation == nil {
			return err
		}
		previous := conversation.HeadCommit
		if previous != nil && *previous == headCommit {
			return nil
		}
		if err := r.conversationRepo.SetHeadCommit(ctx, conversation.IdConversation, headCommit); err != nil {
			return err
		}
		if previous == nil {
			return nil
		}
		message, err = r.conversationRepo.InsertMessage(ctx, conversation.IdConversation,
			constants.ConversationAuthorSystem, constants.ConversationMessageCodeRefreshed, headCommit, nil, &idTask)
		idOwner = conversation.IdUser
		return err
	})
	if err != nil {
		return fmt.Errorf("recording head commit of chat run %d: %w", run.IdRun, err)
	}
	r.notifyOwner(ctx, idOwner, message)
	return nil
}
