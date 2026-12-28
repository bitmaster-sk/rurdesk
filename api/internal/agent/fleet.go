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

// buildFleetItem derives the state of one agent and the work the viewer may see from the agent's runs.
func buildFleetItem(viewer model.RunViewer, idUserAgent int64, runs []*model.AgentFleetRun) *model.AgentFleetItem {
	item := &model.AgentFleetItem{
		IdUserAgent: idUserAgent,
		State:       constants.AgentStateIdle,
		Waiting:     []model.AgentFleetWork{},
	}

	sorted := slices.Clone(runs)
	slices.SortStableFunc(sorted, func(a, b *model.AgentFleetRun) int {
		return cmp.Compare(b.IdRun, a.IdRun)
	})

	for _, run := range sorted {
		if run.IsExecuting {
			item.IsBusy = true
		}
		subject := model.RunSubject{Kind: run.Kind, IdProject: run.IdProject, IdOwner: run.IdOwner}
		// A private run has no work to show, not even to its owner.
		if viewer.Access(subject) != model.RunAccessFull || constants.IsPrivateRunKind(run.Kind) {
			continue
		}
		if run.IsExecuting {
			if item.Working == nil {
				item.Working = fleetWork(run)
			}
			continue
		}
		if isWaitingForPerson(run) {
			item.Waiting = append(item.Waiting, *fleetWork(run))
		}
	}

	switch {
	case len(item.Waiting) > 0:
		item.State = constants.AgentStateWaiting
	case item.IsBusy:
		item.State = constants.AgentStateWorking
	}
	return item
}

func isWaitingForPerson(run *model.AgentFleetRun) bool {
	if run.Phase != constants.PhaseAwaitingInput && run.Phase != constants.PhaseAwaitingApproval {
		return false
	}
	if run.IsIssueFinal {
		return false
	}
	isParked := run.HasIssue && (run.IdAssignee == nil || *run.IdAssignee != run.IdUserAgent)
	return !isParked
}

func fleetWork(run *model.AgentFleetRun) *model.AgentFleetWork {
	return &model.AgentFleetWork{
		IdProject:     *run.IdProject,
		IdIssuePublic: run.IdIssuePublic,
		IssueTitle:    run.IssueTitle,
		ReleaseName:   run.ReleaseName,
		Stage:         run.Stage,
	}
}
