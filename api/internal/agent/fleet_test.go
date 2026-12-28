package agent

import (
	"testing"
	"time"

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

func prClosed() fleetRunOption {
	return func(run *model.AgentFleetRun) { run.IsPrClosed = true }
}

func fleetReleaseRun(idRun int64, phase string) *model.AgentFleetRun {
	return &model.AgentFleetRun{
		IdRun:       idRun,
		IdUserAgent: fleetAgent,
		Kind:        constants.RunKindReleaseNotes,
		IdProject:   fleetId(fleetVisible),
		Phase:       phase,
		Stage:       constants.StageReleaseNotes,
		IdRelease:   fleetId(14),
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

func fleetReleaseWork() model.AgentFleetWork {
	return model.AgentFleetWork{
		IdProject:   fleetVisible,
		IdRelease:   fleetId(14),
		ReleaseName: fleetText("1.4.0"),
		Stage:       constants.StageReleaseNotes,
	}
}

func fleetWaitingWork(idRun int64, reason string) model.AgentFleetWork {
	work := fleetIssueWork(idRun)
	work.WaitReason = &reason
	return work
}

func TestBuildFleetItem(t *testing.T) {
	viewer := model.RunViewer{IdUser: fleetViewer, IdsProject: []int64{fleetVisible}}
	work := func(idRun int64) *model.AgentFleetWork {
		w := fleetIssueWork(idRun)
		return &w
	}

	release := fleetReleaseWork()
	releaseWork := &release

	tests := []struct {
		name        string
		runs        []*model.AgentFleetRun
		wantState   string
		wantBusy    bool
		wantQueue   int
		wantWaiting []model.AgentFleetWork
		wantFailed  []model.AgentFleetWork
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
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(1, constants.WaitReasonAnswer)},
		},
		{
			name:        "issue run awaiting approval",
			runs:        []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseAwaitingApproval)},
			wantState:   constants.AgentStateWaiting,
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(1, constants.WaitReasonApproval)},
		},
		{
			name: "awaiting run and an executing visible run",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseAwaitingApproval),
				fleetExecuting(fleetIssueRun(2, "")),
			},
			wantState:   constants.AgentStateWaiting,
			wantBusy:    true,
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(1, constants.WaitReasonApproval)},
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
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(1, constants.WaitReasonApproval)},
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
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(2, constants.WaitReasonApproval), fleetWaitingWork(1, constants.WaitReasonAnswer)},
		},
		{
			name: "three awaiting runs, one hidden and one parked",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseAwaitingApproval, inProject(fleetHidden)),
				fleetIssueRun(2, constants.PhaseAwaitingApproval),
				fleetIssueRun(3, constants.PhaseAwaitingApproval, assignedTo(nil)),
			},
			wantState:   constants.AgentStateWaiting,
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(2, constants.WaitReasonApproval)},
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
			name:        "executing release notes run",
			runs:        []*model.AgentFleetRun{fleetExecuting(fleetReleaseRun(1, ""))},
			wantState:   constants.AgentStateWorking,
			wantBusy:    true,
			wantWorking: releaseWork,
		},
		{
			name:       "failed run",
			runs:       []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseFailed)},
			wantState:  constants.AgentStateFailed,
			wantFailed: []model.AgentFleetWork{fleetIssueWork(1)},
		},
		{
			name: "failed runs and an executing one",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseFailed),
				fleetIssueRun(3, constants.PhaseFailed),
				fleetExecuting(fleetIssueRun(2, "")),
			},
			wantState:   constants.AgentStateFailed,
			wantBusy:    true,
			wantFailed:  []model.AgentFleetWork{fleetIssueWork(3), fleetIssueWork(1)},
			wantWorking: work(2),
		},
		{
			name: "failed run and an awaiting one",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseFailed),
				fleetIssueRun(2, constants.PhaseAwaitingInput),
			},
			wantState:   constants.AgentStateFailed,
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(2, constants.WaitReasonAnswer)},
			wantFailed:  []model.AgentFleetWork{fleetIssueWork(1)},
		},
		{
			name:      "failed run in a hidden project",
			runs:      []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseFailed, inProject(fleetHidden))},
			wantState: constants.AgentStateIdle,
		},
		{
			name:       "failed release notes run",
			runs:       []*model.AgentFleetRun{fleetReleaseRun(1, constants.PhaseFailed)},
			wantState:  constants.AgentStateFailed,
			wantFailed: []model.AgentFleetWork{*releaseWork},
		},
		{
			name:      "queued run",
			runs:      []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseQueued)},
			wantState: constants.AgentStateQueued,
			wantQueue: 1,
		},
		{
			name:      "run between two stages",
			runs:      []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseInProgress)},
			wantState: constants.AgentStateQueued,
			wantQueue: 1,
		},
		{
			name: "queued run and an executing one",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseQueued),
				fleetExecuting(fleetIssueRun(2, "")),
			},
			wantState:   constants.AgentStateWorking,
			wantBusy:    true,
			wantQueue:   1,
			wantWorking: work(2),
		},
		{
			name: "queued runs the agent will not start or the viewer may not see",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseQueued, inProject(fleetHidden)),
				fleetChatRun(2, fleetViewer, constants.PhaseQueued),
				fleetIssueRun(3, constants.PhaseQueued, assignedTo(fleetId(8))),
			},
			wantState: constants.AgentStateIdle,
		},
		{
			name: "queued runs of an issue in a final state and of a release",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseQueued, issueFinal()),
				fleetReleaseRun(2, constants.PhaseQueued),
			},
			wantState: constants.AgentStateQueued,
			wantQueue: 2,
		},
		{
			name: "finished runs",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseDone),
				fleetIssueRun(2, constants.PhaseCancelled),
			},
			wantState: constants.AgentStateIdle,
		},
		{
			name:        "pull request that waits for a merge",
			runs:        []*model.AgentFleetRun{fleetIssueRun(1, constants.PhasePrOpen)},
			wantState:   constants.AgentStateWaiting,
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(1, constants.WaitReasonMerge)},
		},
		{
			name: "pull requests of an issue in a final state and of an unassigned one",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhasePrOpen, issueFinal()),
				fleetIssueRun(2, constants.PhasePrOpen, assignedTo(nil)),
			},
			wantState: constants.AgentStateIdle,
		},
		{
			name: "pull request and an executing run",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhasePrOpen),
				fleetExecuting(fleetIssueRun(2, "")),
			},
			wantState:   constants.AgentStateWorking,
			wantBusy:    true,
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(1, constants.WaitReasonMerge)},
			wantWorking: work(2),
		},
		{
			name: "pull request and an executing hidden run",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhasePrOpen),
				fleetExecuting(fleetIssueRun(2, "", inProject(fleetHidden))),
			},
			wantState:   constants.AgentStateWorking,
			wantBusy:    true,
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(1, constants.WaitReasonMerge)},
		},
		{
			name: "pull request and a queued run",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhasePrOpen),
				fleetIssueRun(2, constants.PhaseQueued),
			},
			wantState:   constants.AgentStateQueued,
			wantQueue:   1,
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(1, constants.WaitReasonMerge)},
		},
		{
			name: "pull request and a queued hidden run",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhasePrOpen),
				fleetIssueRun(2, constants.PhaseQueued, inProject(fleetHidden)),
			},
			wantState:   constants.AgentStateWaiting,
			wantWaiting: []model.AgentFleetWork{fleetWaitingWork(1, constants.WaitReasonMerge)},
		},
		{
			name: "pull requests go after the work that stops the agent",
			runs: []*model.AgentFleetRun{
				fleetIssueRun(1, constants.PhaseAwaitingInput),
				fleetIssueRun(2, constants.PhaseFailed, prClosed()),
				fleetIssueRun(3, constants.PhasePrOpen),
				fleetIssueRun(4, constants.PhasePrOpen),
				fleetExecuting(fleetIssueRun(5, "")),
			},
			wantState: constants.AgentStateWaiting,
			wantBusy:  true,
			wantWaiting: []model.AgentFleetWork{
				fleetWaitingWork(2, constants.WaitReasonPrClosed),
				fleetWaitingWork(1, constants.WaitReasonAnswer),
				fleetWaitingWork(4, constants.WaitReasonMerge),
				fleetWaitingWork(3, constants.WaitReasonMerge),
			},
			wantWorking: work(5),
		},
		{
			name:      "run continued after its pull request was closed",
			runs:      []*model.AgentFleetRun{fleetIssueRun(1, constants.PhaseQueued, prClosed())},
			wantState: constants.AgentStateQueued,
			wantQueue: 1,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			item := buildFleetItem(viewer, fleetAgent, tt.runs)

			assert.Equal(t, &model.AgentFleetItem{
				IdUserAgent: fleetAgent,
				State:       tt.wantState,
				IsBusy:      tt.wantBusy,
				QueueCount:  tt.wantQueue,
				Waiting:     append([]model.AgentFleetWork{}, tt.wantWaiting...),
				Failed:      append([]model.AgentFleetWork{}, tt.wantFailed...),
				Working:     tt.wantWorking,
			}, item)
		})
	}
}

func TestBuildFleetItemTellsTheTimeOfTheWork(t *testing.T) {
	viewer := model.RunViewer{IdUser: fleetViewer, IdsProject: []int64{fleetVisible}}
	start := time.Date(2026, 12, 28, 10, 0, 0, 0, time.UTC)
	end := start.Add(time.Minute)
	timed := func(run *model.AgentFleetRun) *model.AgentFleetRun {
		run.Attempts = []model.TaskAttempt{{Status: constants.TaskStatusCompleted, StartedAt: &start, FinishedAt: &end}}
		run.IsStale = true
		return run
	}
	working := timed(fleetExecuting(fleetIssueRun(1, "")))
	working.Attempts = append(working.Attempts, model.TaskAttempt{Status: constants.TaskStatusActive, StartedAt: &end})

	item := buildFleetItem(viewer, fleetAgent, []*model.AgentFleetRun{
		working,
		timed(fleetIssueRun(2, constants.PhaseAwaitingInput)),
		timed(fleetIssueRun(3, constants.PhaseFailed)),
	})

	assert.Equal(t, int64(60_000), item.Working.ElapsedMs)
	assert.Equal(t, &end, item.Working.RunningSince)
	assert.True(t, item.Working.IsStale)
	for _, work := range []model.AgentFleetWork{item.Waiting[0], item.Failed[0]} {
		assert.Equal(t, int64(60_000), work.ElapsedMs)
		assert.Nil(t, work.RunningSince)
		assert.False(t, work.IsStale)
	}
}

func TestBuildFleetItemKeepsHiddenStaleWorkSecret(t *testing.T) {
	viewer := model.RunViewer{IdUser: fleetViewer, IdsProject: []int64{fleetVisible}}
	for _, run := range []*model.AgentFleetRun{
		fleetExecuting(fleetIssueRun(1, "", inProject(fleetHidden))),
		fleetExecuting(fleetChatRun(1, fleetViewer, "")),
	} {
		run.IsStale = true

		item := buildFleetItem(viewer, fleetAgent, []*model.AgentFleetRun{run})

		assert.Equal(t, constants.AgentStateWorking, item.State)
		assert.Nil(t, item.Working)
	}
}
