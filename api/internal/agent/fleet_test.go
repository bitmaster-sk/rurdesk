package agent

import (
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/assert"
)

const (
	fleetAgent   int64 = 5
	fleetViewer  int64 = 7
	fleetVisible int64 = 1
	fleetHidden  int64 = 9
)

func fleetId(v int64) *int64 { return &v }

func fleetText(v string) *string { return &v }

type fleetRunOption func(*model.AgentFleetRun)

func inProject(idProject int64) fleetRunOption {
	return func(run *model.AgentFleetRun) { run.IdProject = fleetId(idProject) }
}

func assignedTo(idUser *int64) fleetRunOption {
	return func(run *model.AgentFleetRun) { run.IdAssignee = idUser }
}

func issueFinal() fleetRunOption {
	return func(run *model.AgentFleetRun) { run.IsIssueFinal = true }
}

// fleetIssueRun is a run of issue #(100 + idRun) assigned to the agent in the visible project.
func fleetIssueRun(idRun int64, phase string, options ...fleetRunOption) *model.AgentFleetRun {
	run := &model.AgentFleetRun{
		IdRun:         idRun,
		IdUserAgent:   fleetAgent,
		Kind:          constants.RunKindIssue,
		IdProject:     fleetId(fleetVisible),
		Phase:         phase,
		Stage:         constants.StageDesign,
		HasIssue:      true,
		IdIssuePublic: fleetId(100 + idRun),
		IssueTitle:    fleetText("Issue title"),
		IdAssignee:    fleetId(fleetAgent),
	}
	for _, option := range options {
		option(run)
	}
	return run
}

func fleetExecuting(run *model.AgentFleetRun) *model.AgentFleetRun {
	run.IsExecuting = true
	run.Phase = constants.PhaseInProgress
	return run
}

func fleetChatRun(idRun int64, idOwner int64, phase string) *model.AgentFleetRun {
	return &model.AgentFleetRun{
		IdRun:       idRun,
		IdUserAgent: fleetAgent,
		Kind:        constants.RunKindChat,
		IdProject:   fleetId(fleetVisible),
		Phase:       phase,
		Stage:       constants.StageChat,
		IdOwner:     fleetId(idOwner),
	}
}

func fleetReleaseRun(idRun int64) *model.AgentFleetRun {
	return &model.AgentFleetRun{
		IdRun:       idRun,
		IdUserAgent: fleetAgent,
		Kind:        constants.RunKindReleaseNotes,
		IdProject:   fleetId(fleetVisible),
		Phase:       constants.PhaseInProgress,
		IsExecuting: true,
		Stage:       constants.StageReleaseNotes,
		ReleaseName: fleetText("1.4.0"),
	}
}

func fleetIssueWork(idRun int64) model.AgentFleetWork {
	return model.AgentFleetWork{
		IdProject:     fleetVisible,
		IdIssuePublic: fleetId(100 + idRun),
		IssueTitle:    fleetText("Issue title"),
		Stage:         constants.StageDesign,
	}
}

func TestBuildFleetItem(t *testing.T) {
	viewer := model.RunViewer{IdUser: fleetViewer, IdsProject: []int64{fleetVisible}}
	work := func(idRun int64) *model.AgentFleetWork {
		w := fleetIssueWork(idRun)
		return &w
	}

	tests := []struct {
		name        string
		runs        []*model.AgentFleetRun
		wantState   string
		wantBusy    bool
		wantWaiting []model.AgentFleetWork
		wantWorking *model.AgentFleetWork
	}{
		{
			name:      "no runs",
			wantState: constants.AgentStateIdle,
		},
		{
			name:        "executing issue run in a visible project",
			runs:        []*model.AgentFleetRun{fleetExecuting(fleetIssueRun(1, ""))},
			wantState:   constants.AgentStateWorking,
			wantBusy:    true,
			wantWorking: work(1),
		},
		{
			name:      "executing issue run in a hidden project",
			runs:      []*model.AgentFleetRun{fleetExecuting(fleetIssueRun(1, "", inProject(fleetHidden)))},
			wantState: constants.AgentStateWorking,
			wantBusy:  true,
		},
		{
			name: "executing chat of somebody else",
			runs: []*model.AgentFleetRun{
				fleetExecuting(fleetChatRun(1, 8, "")),
			},
			wantState: constants.AgentStateWorking,
			wantBusy:  true,
		},
		{
			name: "executing chat of the viewer",
			runs: []*model.AgentFleetRun{
				fleetExecuting(fleetChatRun(1, fleetViewer, "")),
			},
			wantState: constants.AgentStateWorking,
			wantBusy:  true,
		},
		{
			name: "idle chats of the viewer and of somebody else",
			runs: []*model.AgentFleetRun{
				fleetChatRun(1, fleetViewer, constants.PhaseAwaitingInput),
				fleetChatRun(2, 8, constants.PhaseAwaitingInput),
			},
			wantState: constants.AgentStateIdle,
		},
		{
			name:        "issue run awaiting input",
			runs:        []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseAwaitingInput)},
			wantState:   constants.AgentStateWaiting,
			wantWaiting: []model.AgentFleetWork{fleetIssueWork(1)},
		},
		{
			name:        "issue run awaiting approval",
			runs:        []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseAwaitingApproval)},
			wantState:   constants.AgentStateWaiting,
			wantWaiting: []model.AgentFleetWork{fleetIssueWork(1)},
		},
		{
			name: "awaiting run and an executing visible run",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseAwaitingApproval),
				fleetExecuting(fleetIssueRun(2, "")),
			},
			wantState:   constants.AgentStateWaiting,
			wantBusy:    true,
			wantWaiting: []model.AgentFleetWork{fleetIssueWork(1)},
			wantWorking: work(2),
		},
		{
			name: "awaiting run and an executing hidden run",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseAwaitingApproval),
				fleetExecuting(fleetIssueRun(2, "", inProject(fleetHidden))),
			},
			wantState:   constants.AgentStateWaiting,
			wantBusy:    true,
			wantWaiting: []model.AgentFleetWork{fleetIssueWork(1)},
		},
		{
			name:      "awaiting run in a hidden project",
			runs:      []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseAwaitingApproval, inProject(fleetHidden))},
			wantState: constants.AgentStateIdle,
		},
		{
			name: "awaiting run in a hidden project and an executing run",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseAwaitingApproval, inProject(fleetHidden)),
				fleetExecuting(fleetIssueRun(2, "")),
			},
			wantState:   constants.AgentStateWorking,
			wantBusy:    true,
			wantWorking: work(2),
		},
		{
			name:      "awaiting run of an issue assigned to somebody else",
			runs:      []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseAwaitingApproval, assignedTo(fleetId(8)))},
			wantState: constants.AgentStateIdle,
		},
		{
			name:      "awaiting run of an unassigned issue",
			runs:      []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseAwaitingInput, assignedTo(nil))},
			wantState: constants.AgentStateIdle,
		},
		{
			name:      "awaiting run of an issue in a final state",
			runs:      []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseAwaitingApproval, issueFinal())},
			wantState: constants.AgentStateIdle,
		},
		{
			name:        "executing run of an issue in a final state",
			runs:        []*model.AgentFleetRun{fleetExecuting(fleetIssueRun(1, "", issueFinal()))},
			wantState:   constants.AgentStateWorking,
			wantBusy:    true,
			wantWorking: work(1),
		},
		{
			name: "two awaiting runs",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseAwaitingInput),
				fleetIssueRun(2, constants.PhaseAwaitingApproval),
			},
			wantState:   constants.AgentStateWaiting,
			wantWaiting: []model.AgentFleetWork{fleetIssueWork(2), fleetIssueWork(1)},
		},
		{
			name: "three awaiting runs, one hidden and one parked",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseAwaitingApproval, inProject(fleetHidden)),
				fleetIssueRun(2, constants.PhaseAwaitingApproval),
				fleetIssueRun(3, constants.PhaseAwaitingApproval, assignedTo(nil)),
			},
			wantState:   constants.AgentStateWaiting,
			wantWaiting: []model.AgentFleetWork{fleetIssueWork(2)},
		},
		{
			name: "two executing visible runs",
			runs: []*model.AgentFleetRun{
				fleetExecuting(fleetIssueRun(2, "")),
				fleetExecuting(fleetIssueRun(1, "")),
			},
			wantState:   constants.AgentStateWorking,
			wantBusy:    true,
			wantWorking: work(2),
		},
		{
			name: "executing hidden run and an executing visible run",
			runs: []*model.AgentFleetRun{
				fleetExecuting(fleetIssueRun(1, "")),
				fleetExecuting(fleetIssueRun(2, "", inProject(fleetHidden))),
			},
			wantState:   constants.AgentStateWorking,
			wantBusy:    true,
			wantWorking: work(1),
		},
		{
			name:      "executing release notes run",
			runs:      []*model.AgentFleetRun{fleetReleaseRun(1)},
			wantState: constants.AgentStateWorking,
			wantBusy:  true,
			wantWorking: &model.AgentFleetWork{
				IdProject:   fleetVisible,
				ReleaseName: fleetText("1.4.0"),
				Stage:       constants.StageReleaseNotes,
			},
		},
		{
			name: "queued and pr_open runs without an active task",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseQueued),
				fleetIssueRun(2, constants.PhasePrOpen),
			},
			wantState: constants.AgentStateIdle,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			item := buildFleetItem(viewer, fleetAgent, tt.runs)

			wantWaiting := tt.wantWaiting
			if wantWaiting == nil {
				wantWaiting = []model.AgentFleetWork{}
			}
			assert.Equal(t, &model.AgentFleetItem{
				IdUserAgent: fleetAgent,
				State:       tt.wantState,
				IsBusy:      tt.wantBusy,
				Waiting:     wantWaiting,
				Working:     tt.wantWorking,
			}, item)
		})
	}
}
