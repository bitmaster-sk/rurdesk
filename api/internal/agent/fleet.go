package agent

import (
	"cmp"
	"context"
	"slices"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/jackc/pgx/v5/pgxpool"
)

type FleetReader struct {
	pool *pgxpool.Pool
	repo *repository.AgentFleetRepository
}

func NewFleetReader(pool *pgxpool.Pool, repo *repository.AgentFleetRepository) *FleetReader {
	return &FleetReader{pool: pool, repo: repo}
}

// Load returns an item for every agent of the viewer's projects, ordered by agent.
func (f *FleetReader) Load(ctx context.Context, viewer model.RunViewer) ([]*model.AgentFleetItem, error) {
	fleet := []*model.AgentFleetItem{}
	err := extctx.RunInReadTx(ctx, f.pool, func(ctx context.Context) error {
		idsAgent, err := f.repo.LoadAgentIds(ctx, viewer.IdsProject)
		if err != nil || len(idsAgent) == 0 {
			return err
		}
		runs, err := f.repo.LoadRuns(ctx, idsAgent)
		if err != nil {
			return err
		}
		if err := f.loadAttempts(ctx, viewer, runs); err != nil {
			return err
		}
		runsByAgent := make(map[int64][]*model.AgentFleetRun, len(idsAgent))
		for _, run := range runs {
			runsByAgent[run.IdUserAgent] = append(runsByAgent[run.IdUserAgent], run)
		}
		for _, idAgent := range idsAgent {
			fleet = append(fleet, buildFleetItem(viewer, idAgent, runsByAgent[idAgent]))
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return fleet, nil
}

// loadAttempts fills in the attempts of the runs the viewer may see.
func (f *FleetReader) loadAttempts(ctx context.Context, viewer model.RunViewer, runs []*model.AgentFleetRun) error {
	idsRun := []int64{}
	for _, run := range runs {
		if isVisibleWork(viewer, run) {
			idsRun = append(idsRun, run.IdRun)
		}
	}
	if len(idsRun) == 0 {
		return nil
	}
	attempts, err := f.repo.LoadAttempts(ctx, idsRun)
	if err != nil {
		return err
	}
	for _, run := range runs {
		run.Attempts = attempts[run.IdRun]
	}
	return nil
}

// buildFleetItem derives the state of one agent and the work the viewer may see from the agent's runs.
func buildFleetItem(viewer model.RunViewer, idUserAgent int64, runs []*model.AgentFleetRun) *model.AgentFleetItem {
	item := &model.AgentFleetItem{
		IdUserAgent: idUserAgent,
		Waiting:     []model.AgentFleetWork{},
		Failed:      []model.AgentFleetWork{},
	}
	merges := []model.AgentFleetWork{}

	sorted := slices.Clone(runs)
	slices.SortStableFunc(sorted, func(a, b *model.AgentFleetRun) int {
		return cmp.Compare(b.IdRun, a.IdRun)
	})

	for _, run := range sorted {
		if run.IsExecuting {
			item.IsBusy = true
		}
		if !isVisibleWork(viewer, run) {
			continue
		}
		if run.IsExecuting {
			if item.Working == nil {
				item.Working = fleetWork(run)
				item.Working.IsStale = run.IsStale
			}
			continue
		}
		if isParked(run) {
			continue
		}
		if run.Phase == constants.PhaseQueued || run.Phase == constants.PhaseInProgress {
			item.QueueCount++
			continue
		}
		if run.IsIssueFinal {
			continue
		}
		work := fleetWork(run)
		work.WaitReason = waitReason(run)
		switch {
		case work.WaitReason == nil:
			if run.Phase == constants.PhaseFailed {
				item.Failed = append(item.Failed, *work)
			}
		case *work.WaitReason == constants.WaitReasonMerge:
			merges = append(merges, *work)
		default:
			item.Waiting = append(item.Waiting, *work)
		}
	}

	item.State = fleetState(item, len(merges) > 0)
	item.Waiting = append(item.Waiting, merges...)
	return item
}

// fleetState expects item.Waiting without the pull requests that wait for a merge.
func fleetState(item *model.AgentFleetItem, hasMerges bool) string {
	switch {
	case len(item.Failed) > 0:
		return constants.AgentStateFailed
	case len(item.Waiting) > 0:
		return constants.AgentStateWaiting
	case item.IsBusy:
		return constants.AgentStateWorking
	case item.QueueCount > 0:
		return constants.AgentStateQueued
	case hasMerges:
		return constants.AgentStateWaiting
	default:
		return constants.AgentStateIdle
	}
}

// isVisibleWork is false for every private run: it has no work to show, not even to its owner.
func isVisibleWork(viewer model.RunViewer, run *model.AgentFleetRun) bool {
	subject := model.RunSubject{Kind: run.Kind, IdProject: run.IdProject, IdOwner: run.IdOwner}
	return viewer.Access(subject) == model.RunAccessFull && !constants.IsPrivateRunKind(run.Kind)
}

// isParked tells whether the issue of the run is no longer assigned to the agent.
func isParked(run *model.AgentFleetRun) bool {
	return run.HasIssue && (run.IdAssignee == nil || *run.IdAssignee != run.IdUserAgent)
}

// waitReason returns nil for a run that does not wait for a person.
func waitReason(run *model.AgentFleetRun) *string {
	var reason string
	switch run.Phase {
	case constants.PhaseAwaitingInput:
		reason = constants.WaitReasonAnswer
	case constants.PhaseAwaitingApproval:
		reason = constants.WaitReasonApproval
	case constants.PhasePrOpen:
		reason = constants.WaitReasonMerge
	case constants.PhaseFailed:
		if !run.IsPrClosed {
			return nil
		}
		reason = constants.WaitReasonPrClosed
	default:
		return nil
	}
	return &reason
}

func fleetWork(run *model.AgentFleetRun) *model.AgentFleetWork {
	elapsedMs, runningSince := RunTime(run.Attempts)
	return &model.AgentFleetWork{
		IdProject:     *run.IdProject,
		IdIssuePublic: run.IdIssuePublic,
		IssueTitle:    run.IssueTitle,
		IdRelease:     run.IdRelease,
		ReleaseName:   run.ReleaseName,
		Stage:         run.Stage,
		ElapsedMs:     elapsedMs,
		RunningSince:  runningSince,
	}
}
