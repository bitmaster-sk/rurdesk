package agent

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/assert"
)

type runRowOption func(*model.AgentRunListRow)

var runListStart = time.Date(2026, 12, 30, 10, 0, 0, 0, time.UTC)

func runListAt(minute int) *time.Time {
	at := runListStart.Add(time.Duration(minute) * time.Minute)
	return &at
}

func executingRow(row *model.AgentRunListRow) { row.IsExecuting = true }

func parkedRow(row *model.AgentRunListRow) { row.IdAssignee = fleetId(fleetViewer) }

func unassignedRow(row *model.AgentRunListRow) { row.IdAssignee = nil }

func closedRow(row *model.AgentRunListRow) { row.IsIssueFinal = true }

func prClosedRow(row *model.AgentRunListRow) { row.IsPrClosed = true }

func runRow(phase string, options ...runRowOption) *model.AgentRunListRow {
	row := &model.AgentRunListRow{
		IdRun: 1, IdUserAgent: fleetAgent, Kind: constants.RunKindIssue, IdProject: fleetId(fleetVisible), Phase: phase,
		HasIssue: true, IdIssuePublic: fleetId(101), IssueTitle: fleetText("Issue title"), IdAssignee: fleetId(fleetAgent),
		CreatedAt: runListStart,
	}
	if constants.TerminalPhases[phase] {
		row.FinishedAt = runListAt(90)
	}
	for _, option := range options {
		option(row)
	}
	return row
}

func releaseRow(phase string) *model.AgentRunListRow {
	return &model.AgentRunListRow{
		IdRun: 2, IdUserAgent: fleetAgent, Kind: constants.RunKindReleaseNotes, IdProject: fleetId(fleetVisible), Phase: phase,
		IdRelease: fleetId(14), ReleaseName: fleetText("1.4.0"), CreatedAt: runListStart,
	}
}

func privateRow(kind, phase string, options ...runRowOption) *model.AgentRunListRow {
	row := &model.AgentRunListRow{
		IdRun: 3, IdUserAgent: fleetAgent, Kind: kind, IdProject: fleetId(fleetVisible), Phase: phase,
		IdOwner: fleetId(fleetViewer), IdConversation: fleetId(303), ConversationTitle: fleetText("Chat title"), CreatedAt: runListStart,
	}
	if constants.TerminalPhases[phase] {
		row.FinishedAt = runListAt(90)
	}
	for _, option := range options {
		option(row)
	}
	return row
}

func TestRunListState(t *testing.T) {
	tests := []struct {
		name       string
		row        *model.AgentRunListRow
		wantState  string
		wantReason string
	}{
		{"queued", runRow("queued"), "queued", ""},
		{"between two stages", runRow("in_progress"), "queued", ""},
		{"executing", runRow("in_progress", executingRow), "working", ""},
		{"question", runRow("awaiting_input"), "waiting", "answer"},
		{"approval", runRow("awaiting_approval"), "waiting", "approval"},
		{"open pull request", runRow("pr_open"), "waiting", "merge"},
		{"done", runRow("done"), "done", ""},
		{"failed", runRow("failed"), "failed", ""},
		{"pull request closed without a merge", runRow("failed", prClosedRow), "failed", "pr_closed"},
		{"cancelled", runRow("cancelled"), "cancelled", ""},
		{"unassigned while queued", runRow("queued", unassignedRow), "paused", ""},
		{"reassigned while waiting", runRow("awaiting_approval", parkedRow), "paused", ""},
		{"reassigned while executing", runRow("in_progress", parkedRow, executingRow), "working", ""},
		{"open pull request of a reassigned issue", runRow("pr_open", parkedRow), "waiting", "merge"},
		{"closed issue while queued", runRow("queued", closedRow), "queued", ""},
		{"closed issue while waiting", runRow("awaiting_input", closedRow), "closed", ""},
		{"closed issue while executing", runRow("in_progress", closedRow, executingRow), "working", ""},
		{"closed and reassigned issue", runRow("awaiting_approval", closedRow, parkedRow), "paused", ""},
		{"open pull request of a closed issue", runRow("pr_open", closedRow), "closed", ""},
		{"open pull request of a closed and reassigned issue", runRow("pr_open", closedRow, parkedRow), "closed", ""},
		{"done run of a closed and reassigned issue", runRow("done", closedRow, parkedRow), "done", ""},
		{"queued release notes", releaseRow("queued"), "queued", ""},
		{"release notes with a question", releaseRow("awaiting_input"), "waiting", "answer"},
		{"answering chat", privateRow("chat", "in_progress", executingRow), "working", ""},
		{"queued chat", privateRow("chat", "queued"), "queued", ""},
		{"answered chat", privateRow("chat", "awaiting_input"), "answered", ""},
		{"cancelled chat", privateRow("chat", "cancelled"), "cancelled", ""},
		{"answering report conversation", privateRow("report", "in_progress", executingRow), "working", ""},
		{"answered report conversation", privateRow("report", "awaiting_input"), "answered", ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			state, reason := runListState(tt.row)
			assert.Equal(t, tt.wantState, state)
			assert.Equal(t, tt.wantReason, valueOrEmpty(reason))
		})
	}
}

func listAttempt(stage, status string, startedAt, finishedAt *time.Time) model.TaskAttempt {
	return model.TaskAttempt{IdUserAgent: fleetId(fleetAgent), Stage: stage, AttemptNo: 1, Status: status,
		CreatedAt: *startedAt, StartedAt: startedAt, FinishedAt: finishedAt}
}

func withCost(attempt model.TaskAttempt, cost float64, isEstimated bool) model.TaskAttempt {
	attempt.CostUsd, attempt.CostEstimated = &cost, isEstimated
	return attempt
}

var runListViewer = model.RunViewer{IdUser: fleetViewer, IdsProject: []int64{fleetVisible}}

func TestRunListItemOfAnIssue(t *testing.T) {
	row := runRow(constants.PhaseInProgress, executingRow)
	row.IsStale = true
	row.StagePlan = json.RawMessage(`{"stages":[{"name":"pickup"},{"name":"brainstorming","skip":true},{"name":"design"},{"name":"implementation"}]}`)
	attempts := []model.TaskAttempt{
		withCost(listAttempt(constants.StagePickup, constants.TaskStatusCompleted, runListAt(0), runListAt(1)), 0.5, false),
		withCost(listAttempt(constants.StageDesign, constants.TaskStatusCompleted, runListAt(2), runListAt(5)), 0.25, true),
		listAttempt(constants.StageImplementation, constants.TaskStatusActive, runListAt(9), nil),
	}

	cost := 0.75

	item := toAgentRunListItem(runListViewer, row, attempts, []time.Time{*runListAt(8)})

	assert.Equal(t, &model.AgentRunListItem{
		IdRun: 1, Kind: "issue", State: "working", IdUserAgent: fleetAgent, IdProject: fleetId(fleetVisible),
		IdIssuePublic: fleetId(101), IssueTitle: fleetText("Issue title"), Stage: "implementation",
		Stages: []model.AgentRunStage{
			{Stage: "pickup", Status: "done"}, {Stage: "brainstorming", Status: "skipped"},
			{Stage: "design", Status: "done"}, {Stage: "implementation", Status: "active"},
		},
		ElapsedMs: 4 * 60000, RunningSince: runListAt(9), IsStale: true,
		CostUsd: &cost, IsCostEstimated: true, CreatedAt: runListStart,
	}, item)
}

func TestRunListItemKeepsAnApprovedDesignDone(t *testing.T) {
	row := runRow(constants.PhaseAwaitingApproval)
	row.StagePlan = json.RawMessage(`{"stages":[{"name":"design"},{"name":"implementation_plan"}]}`)
	attempts := []model.TaskAttempt{
		listAttempt(constants.StageDesign, constants.TaskStatusCompleted, runListAt(0), runListAt(1)),
		listAttempt(constants.StageImplementationPlan, constants.TaskStatusCompleted, runListAt(3), runListAt(4)),
	}

	item := toAgentRunListItem(runListViewer, row, attempts, []time.Time{*runListAt(2)})

	assert.Equal(t, []model.AgentRunStage{
		{Stage: "design", Status: "done"}, {Stage: "implementation_plan", Status: "awaiting_approval"},
	}, item.Stages)
	assert.Equal(t, "implementation_plan", item.Stage)
	assert.Nil(t, item.CostUsd)
}

func TestRunListItemOfAFinishedRunAndARelease(t *testing.T) {
	finished := toAgentRunListItem(runListViewer, runRow(constants.PhaseFailed, prClosedRow), nil, nil)
	assert.True(t, finished.IsFinished)
	assert.Equal(t, runListAt(90), finished.FinishedAt)
	assert.Equal(t, fleetText("pr_closed"), finished.WaitReason)
	assert.Empty(t, finished.Stage)

	release := toAgentRunListItem(runListViewer, releaseRow(constants.PhaseQueued), nil, nil)
	assert.False(t, release.IsFinished)
	assert.Equal(t, fleetId(14), release.IdRelease)
	assert.Equal(t, fleetText("1.4.0"), release.ReleaseName)
	assert.NotNil(t, release.Stages)
}

func TestRunListItemOfAPrivateRun(t *testing.T) {
	answering := toAgentRunListItem(runListViewer, privateRow("chat", "in_progress", executingRow),
		[]model.TaskAttempt{withCost(listAttempt("chat", "active", runListAt(7), nil), 2, false)}, nil)
	assert.Equal(t, &model.AgentRunListItem{
		IdRun: 3, Kind: "chat", State: "working", IdUserAgent: fleetAgent, IdProject: fleetId(fleetVisible),
		IdConversation: fleetId(303), ConversationTitle: fleetText("Chat title"), Stage: "chat",
		Stages: []model.AgentRunStage{}, RunningSince: runListAt(7), CreatedAt: runListStart,
	}, answering)

	finished := toAgentRunListItem(runListViewer, privateRow("report", "cancelled"),
		[]model.TaskAttempt{listAttempt("report", "completed", runListAt(0), runListAt(1))}, nil)
	assert.True(t, finished.IsFinished)
	assert.Empty(t, finished.Stage)
	assert.Zero(t, finished.ElapsedMs)
	assert.Empty(t, finished.Stages)

	answered := privateRow("chat", "awaiting_input")
	answered.FinishedAt = runListAt(8)
	item := toAgentRunListItem(runListViewer, answered, []model.TaskAttempt{listAttempt("chat", "completed", runListAt(7), runListAt(8))}, nil)
	assert.True(t, item.IsFinished)
	assert.Equal(t, runListAt(8), item.FinishedAt)
	assert.False(t, toAgentRunListItem(runListViewer, privateRow("chat", "queued"), nil, nil).IsFinished)
	assert.False(t, toAgentRunListItem(runListViewer, runRow("awaiting_input"), nil, nil).IsFinished)
}

func TestRunListItemNamesOnlyAReportTheOwnerSees(t *testing.T) {
	const idAuthor int64 = 70
	report := func(idProject, idCreator int64, isShared bool) *model.AgentRunListRow {
		row := privateRow("report", "in_progress", executingRow)
		row.IdReport, row.ReportName = fleetId(44), fleetText("Velocity")
		row.IdReportProject, row.IdReportCreator, row.IsReportShared = &idProject, &idCreator, isShared
		return row
	}
	tests := []struct {
		name      string
		row       *model.AgentRunListRow
		isVisible bool
	}{
		{"own", report(fleetVisible, fleetViewer, false), true},
		{"shared", report(fleetVisible, idAuthor, true), true},
		{"no longer shared", report(fleetVisible, idAuthor, false), false},
		{"own in a project the owner left", report(fleetHidden, fleetViewer, true), false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			item := toAgentRunListItem(runListViewer, tt.row, nil, nil)
			assert.Equal(t, fleetText("Chat title"), item.ConversationTitle)
			if tt.isVisible {
				assert.Equal(t, fleetId(44), item.IdReport)
				assert.Equal(t, fleetText("Velocity"), item.ReportName)
				assert.Equal(t, fleetId(303), item.IdConversation)
				return
			}
			assert.Nil(t, item.IdReport)
			assert.Nil(t, item.ReportName)
			assert.Nil(t, item.IdConversation)
		})
	}
}
