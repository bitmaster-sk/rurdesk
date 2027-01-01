package agent

import (
	"cmp"
	"context"
	"slices"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/jackc/pgx/v5/pgxpool"
)

// RunListReader must not depend on a repository that reports run changes, as those depend on it.
type RunListReader struct {
	pool      *pgxpool.Pool
	repo      *repository.AgentRunListRepository
	fleetRepo *repository.AgentFleetRepository
}

func NewRunListReader(pool *pgxpool.Pool, repo *repository.AgentRunListRepository, fleetRepo *repository.AgentFleetRepository) *RunListReader {
	return &RunListReader{pool: pool, repo: repo, fleetRepo: fleetRepo}
}

// LoadRuns returns a page of the runs the viewer may see and its last run when others follow.
func (l *RunListReader) LoadRuns(ctx context.Context, viewer model.RunViewer, filter model.AgentRunListFilter) ([]*model.AgentRunListItem, *model.AgentRunCursor, error) {
	var listed []*listedRun
	var last *model.AgentRunCursor
	err := extctx.RunInReadTx(ctx, l.pool, func(ctx context.Context) error {
		rows, err := l.loadRows(ctx, viewer, filter)
		if err != nil {
			return err
		}
		if len(rows) > filter.Limit {
			rows = rows[:filter.Limit]
			last = toRunCursor(rows[filter.Limit-1], filter.View)
		}
		listed, err = l.loadDetails(ctx, rows)
		return err
	})
	if err != nil {
		return nil, nil, err
	}
	items := []*model.AgentRunListItem{}
	for _, run := range listed {
		if run.isVisible(viewer) {
			items = append(items, run.item(viewer))
		}
	}
	return items, last, nil
}

// loadChangedRuns returns the runs the change is about. The caller must filter them by what the viewer may see.
func (l *RunListReader) loadChangedRuns(ctx context.Context, change repository.AgentRunChange) ([]*listedRun, error) {
	var listed []*listedRun
	err := extctx.RunInReadTx(ctx, l.pool, func(ctx context.Context) error {
		rows, err := l.repo.LoadChangedRuns(ctx, change)
		if err != nil {
			return err
		}
		listed, err = l.loadDetails(ctx, rows)
		return err
	})
	return listed, err
}

// loadRows returns the rows of the page and at least one more when others follow.
func (l *RunListReader) loadRows(ctx context.Context, viewer model.RunViewer, filter model.AgentRunListFilter) ([]*model.AgentRunListRow, error) {
	if filter.View == constants.RunViewFinished {
		return l.repo.LoadFinishedRuns(ctx, viewer, filter, filter.Limit+1)
	}
	rows, err := l.repo.LoadActiveRuns(ctx, viewer)
	if err != nil {
		return nil, err
	}
	rows = slices.DeleteFunc(rows, func(row *model.AgentRunListRow) bool { return !matchesActive(row, filter) })
	slices.SortFunc(rows, func(a, b *model.AgentRunListRow) int {
		return compareActive(toRunCursor(a, filter.View), toRunCursor(b, filter.View))
	})
	return rows, nil
}

func toRunCursor(row *model.AgentRunListRow, view string) *model.AgentRunCursor {
	if view == constants.RunViewFinished {
		return &model.AgentRunCursor{IdRun: row.IdRun, FinishedAt: row.FinishedAt}
	}
	state, _ := runListState(row)
	return &model.AgentRunCursor{IdRun: row.IdRun, State: state}
}

// compareActive orders active runs by their state, then from the newest one.
func compareActive(a, b *model.AgentRunCursor) int {
	states := constants.RunStatesByView[constants.RunViewActive]
	return cmp.Or(cmp.Compare(slices.Index(states, a.State), slices.Index(states, b.State)), cmp.Compare(b.IdRun, a.IdRun))
}

func matchesActive(row *model.AgentRunListRow, filter model.AgentRunListFilter) bool {
	state, _ := runListState(row)
	return (filter.After == nil || compareActive(filter.After, toRunCursor(row, filter.View)) < 0) &&
		(filter.IdUserAgent == nil || row.IdUserAgent == *filter.IdUserAgent) &&
		(filter.IdProject == nil || (row.IdProject != nil && *row.IdProject == *filter.IdProject)) &&
		(filter.Kind == "" || row.Kind == filter.Kind) &&
		(filter.State == "" || state == filter.State)
}

// listedRun holds what the items of a run for different viewers are built from.
type listedRun struct {
	row       *model.AgentRunListRow
	attempts  []model.TaskAttempt
	approvals []time.Time
}

func (r *listedRun) isVisible(viewer model.RunViewer) bool {
	subject := model.RunSubject{Kind: r.row.Kind, IdProject: r.row.IdProject, IdOwner: r.row.IdOwner}
	return viewer.Access(subject) == model.RunAccessFull
}

func (r *listedRun) item(viewer model.RunViewer) *model.AgentRunListItem {
	return toAgentRunListItem(viewer, r.row, r.attempts, r.approvals)
}

func (l *RunListReader) loadDetails(ctx context.Context, rows []*model.AgentRunListRow) ([]*listedRun, error) {
	if len(rows) == 0 {
		return nil, nil
	}
	idsRun := make([]int64, len(rows))
	for i, row := range rows {
		idsRun[i] = row.IdRun
	}
	attempts, err := l.fleetRepo.LoadAttempts(ctx, idsRun)
	if err != nil {
		return nil, err
	}
	approvals, err := l.repo.LoadApprovals(ctx, idsRun)
	if err != nil {
		return nil, err
	}
	listed := make([]*listedRun, len(rows))
	for i, row := range rows {
		listed[i] = &listedRun{row: row, attempts: attempts[row.IdRun], approvals: approvals[row.IdRun]}
	}
	return listed, nil
}

// runListState returns the state of the run and the reason it waits for a person or failed.
func runListState(row *model.AgentRunListRow) (string, *string) {
	reason := waitReason(row.Phase, row.IsPrClosed)
	switch {
	case constants.TerminalPhases[row.Phase]:
		return row.Phase, reason
	case isAnsweredRow(row):
		return constants.RunStateAnswered, nil
	case row.IsExecuting:
		return constants.RunStateWorking, nil
	case isPausedRow(row):
		return constants.RunStatePaused, nil
	case row.Phase == constants.PhaseQueued || row.Phase == constants.PhaseInProgress:
		return constants.RunStateQueued, nil
	case row.IsIssueFinal:
		return constants.RunStateClosed, nil
	default:
		return constants.RunStateWaiting, reason
	}
}

// isAnsweredRow tells whether the run is a conversation that waits for the next message of its owner.
func isAnsweredRow(row *model.AgentRunListRow) bool {
	return row.Phase == constants.PhaseAwaitingInput && constants.IsPrivateRunKind(row.Kind)
}

// isPausedRow expects a run that does not execute, as only then IdUserAgent is the agent of the run.
func isPausedRow(row *model.AgentRunListRow) bool {
	idAssignee := row.IdAssignee
	if !row.HasIssue {
		idAssignee = &row.IdUserAgent
	}
	return IsParked(&model.AgentRun{IdUserAgent: row.IdUserAgent, Phase: row.Phase}, idAssignee)
}

// toAgentRunListItem expects a run the viewer may see, its attempts from the oldest one and the times of its approvals.
func toAgentRunListItem(viewer model.RunViewer, row *model.AgentRunListRow, attempts []model.TaskAttempt, approvals []time.Time) *model.AgentRunListItem {
	item := &model.AgentRunListItem{
		IdRun:             row.IdRun,
		Kind:              row.Kind,
		IsFinished:        constants.TerminalPhases[row.Phase] || isAnsweredRow(row),
		IdUserAgent:       row.IdUserAgent,
		IdProject:         row.IdProject,
		IdIssuePublic:     row.IdIssuePublic,
		IssueTitle:        row.IssueTitle,
		IdRelease:         row.IdRelease,
		ReleaseName:       row.ReleaseName,
		IdConversation:    row.IdConversation,
		ConversationTitle: row.ConversationTitle,
		Stages:            []model.AgentRunStage{},
		IsStale:           row.IsStale,
		CreatedAt:         row.CreatedAt,
		FinishedAt:        row.FinishedAt,
	}
	item.State, item.WaitReason = runListState(row)
	if row.IdReport != nil {
		if canSeeReport(viewer, row) {
			item.IdReport, item.ReportName = row.IdReport, row.ReportName
		} else {
			item.IdConversation = nil
		}
	}

	isPrivate := constants.IsPrivateRunKind(row.Kind)
	if isPrivate && !row.IsExecuting {
		return item
	}
	elapsedMs, runningSince := RunTime(attempts)
	item.Stage = attemptStage(attempts)
	if row.IsExecuting {
		item.RunningSince = runningSince
	}
	if isPrivate {
		// All answers of a conversation share one run.
		return item
	}
	item.ElapsedMs = elapsedMs
	item.Stages = runListStages(row, attempts, approvals)
	item.CostUsd, item.IsCostEstimated = attemptCost(attempts)
	return item
}

func canSeeReport(viewer model.RunViewer, row *model.AgentRunListRow) bool {
	if row.IdReportProject == nil || !slices.Contains(viewer.IdsProject, *row.IdReportProject) {
		return false
	}
	return row.IsReportShared || (row.IdReportCreator != nil && *row.IdReportCreator == viewer.IdUser)
}

// attemptStage returns the stage of the active attempt, or of the last one.
func attemptStage(attempts []model.TaskAttempt) string {
	stage := ""
	for _, attempt := range attempts {
		stage = attempt.Stage
		if attempt.Status == constants.TaskStatusActive {
			break
		}
	}
	return stage
}

func attemptCost(attempts []model.TaskAttempt) (costUsd *float64, isEstimated bool) {
	for _, attempt := range attempts {
		if attempt.CostUsd != nil {
			if costUsd == nil {
				costUsd = new(float64)
			}
			*costUsd += *attempt.CostUsd
		}
		isEstimated = isEstimated || attempt.CostEstimated
	}
	return costUsd, isEstimated
}

func runListStages(row *model.AgentRunListRow, attempts []model.TaskAttempt, approvals []time.Time) []model.AgentRunStage {
	tasks := make([]*model.AgentTask, len(attempts))
	for i, attempt := range attempts {
		tasks[i] = &model.AgentTask{
			IdUserAgent: attempt.IdUserAgent, Stage: attempt.Stage, AttemptNo: attempt.AttemptNo, Status: attempt.Status,
			CreatedAt: attempt.CreatedAt, StartedAt: attempt.StartedAt, FinishedAt: attempt.FinishedAt,
		}
	}
	events := make([]*model.AgentRunEvent, len(approvals))
	for i, approvedAt := range approvals {
		reason := constants.RunEventApproved
		events[i] = &model.AgentRunEvent{ActorType: constants.ActorTypeUser, Reason: &reason, CreatedAt: approvedAt}
	}
	progress := BuildStageProgress(&model.AgentRun{Phase: row.Phase, StagePlan: row.StagePlan}, tasks, events)
	stages := make([]model.AgentRunStage, len(progress))
	for i, stage := range progress {
		stages[i] = model.AgentRunStage{Stage: stage.Stage, Status: stage.Status}
	}
	return stages
}
