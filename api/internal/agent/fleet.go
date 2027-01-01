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

type gatewayOutages interface {
	OfflineSince() map[int64]time.Time
}

type FleetReader struct {
	pool    *pgxpool.Pool
	repo    *repository.AgentFleetRepository
	outages gatewayOutages
}

func NewFleetReader(pool *pgxpool.Pool, repo *repository.AgentFleetRepository, outages gatewayOutages) *FleetReader {
	return &FleetReader{pool: pool, repo: repo, outages: outages}
}

// Load returns an item for every agent of the viewer's projects, ordered by agent.
func (f *FleetReader) Load(ctx context.Context, viewer model.RunViewer) ([]*model.AgentFleetItem, error) {
	fleets, err := f.LoadForViewers(ctx, []model.RunViewer{viewer})
	if err != nil {
		return nil, err
	}
	return fleets[0], nil
}

func (f *FleetReader) LoadForViewers(ctx context.Context, viewers []model.RunViewer) ([][]*model.AgentFleetItem, error) {
	var agents []model.AgentProject
	var runs []*model.AgentFleetRun
	err := extctx.RunInReadTx(ctx, f.pool, func(ctx context.Context) error {
		var err error
		agents, err = f.repo.LoadAgentProjects(ctx, viewedProjects(viewers))
		if err != nil || len(agents) == 0 {
			return err
		}
		idsAgent := make([]int64, len(agents))
		for i, agent := range agents {
			idsAgent[i] = agent.IdUserAgent
		}
		runs, err = f.repo.LoadRuns(ctx, slices.Compact(idsAgent))
		if err != nil {
			return err
		}
		return f.loadAttempts(ctx, viewers, runs)
	})
	if err != nil {
		return nil, err
	}

	runsByAgent := map[int64][]*model.AgentFleetRun{}
	for _, run := range runs {
		runsByAgent[run.IdUserAgent] = append(runsByAgent[run.IdUserAgent], run)
	}
	offlineSince := f.outages.OfflineSince()
	fleets := make([][]*model.AgentFleetItem, len(viewers))
	for i, viewer := range viewers {
		fleets[i] = buildFleet(viewer, agents, runsByAgent, offlineSince)
	}
	return fleets, nil
}

// buildFleet expects the agents ordered by agent.
func buildFleet(viewer model.RunViewer, agents []model.AgentProject, runsByAgent map[int64][]*model.AgentFleetRun, offlineSince map[int64]time.Time) []*model.AgentFleetItem {
	fleet := []*model.AgentFleetItem{}
	for _, agent := range agents {
		isListed := len(fleet) > 0 && fleet[len(fleet)-1].IdUserAgent == agent.IdUserAgent
		if !isListed && slices.Contains(viewer.IdsProject, agent.IdProject) {
			item := buildFleetItem(viewer, agent.IdUserAgent, runsByAgent[agent.IdUserAgent])
			if since, isOffline := offlineSince[agent.IdUserAgent]; isOffline {
				item.State = constants.AgentStateOffline
				item.OfflineSince = &since
			}
			fleet = append(fleet, item)
		}
	}
	return fleet
}

func viewedProjects(viewers []model.RunViewer) []int64 {
	idsProject := []int64{}
	for _, viewer := range viewers {
		idsProject = append(idsProject, viewer.IdsProject...)
	}
	slices.Sort(idsProject)
	return slices.Compact(idsProject)
}

func (f *FleetReader) loadAttempts(ctx context.Context, viewers []model.RunViewer, runs []*model.AgentFleetRun) error {
	idsRun := []int64{}
	for _, run := range runs {
		if slices.ContainsFunc(viewers, func(viewer model.RunViewer) bool { return isVisibleWork(viewer, run) }) {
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

func buildFleetItem(viewer model.RunViewer, idUserAgent int64, runs []*model.AgentFleetRun) *model.AgentFleetItem {
	item := &model.AgentFleetItem{
		IdUserAgent: idUserAgent,
		Waiting:     []model.AgentFleetWork{},
		Failed:      []model.AgentFleetWork{},
	}
	merges := []model.AgentFleetWork{}
	isHiddenMerge := false

	sorted := slices.Clone(runs)
	slices.SortStableFunc(sorted, func(a, b *model.AgentFleetRun) int {
		return cmp.Compare(b.IdRun, a.IdRun)
	})

	for _, run := range sorted {
		isVisible := isVisibleWork(viewer, run)
		if run.IsExecuting {
			item.IsBusy = true
			// Other visible work goes before a conversation.
			if isVisible && (item.Working == nil || (item.Working.IdConversation != nil && !constants.IsPrivateRunKind(run.Kind))) {
				item.Working = fleetWork(run)
				item.Working.IsStale = run.IsStale
			}
			continue
		}
		if constants.IsPrivateRunKind(run.Kind) || isParked(run) {
			continue
		}
		if run.Phase == constants.PhaseQueued || run.Phase == constants.PhaseInProgress {
			item.QueueCount++
			continue
		}
		if run.IsIssueFinal {
			continue
		}
		reason := waitReason(run.Phase, run.IsPrClosed)
		switch {
		case reason == nil:
			if run.Phase == constants.PhaseFailed {
				item.IsHiddenFailed = addWork(&item.Failed, run, reason, isVisible) || item.IsHiddenFailed
			}
		case *reason == constants.WaitReasonMerge:
			isHiddenMerge = addWork(&merges, run, reason, isVisible) || isHiddenMerge
		default:
			item.IsHiddenWaiting = addWork(&item.Waiting, run, reason, isVisible) || item.IsHiddenWaiting
		}
	}

	item.State = fleetState(item, len(merges) > 0 || isHiddenMerge)
	if item.State == constants.AgentStateWaiting {
		item.IsHiddenWaiting = item.IsHiddenWaiting || isHiddenMerge
		// A visible pull request stops only an agent that has nothing else to do.
		isIdle := !item.IsBusy && item.QueueCount == 0
		if len(item.Waiting) == 0 && (len(merges) == 0 || !isIdle) {
			item.State = constants.AgentStateWaitingOthers
		}
	}
	item.Waiting = append(item.Waiting, merges...)
	return item
}

// addWork adds the run to the works when the viewer may see it and tells whether it is hidden.
func addWork(works *[]model.AgentFleetWork, run *model.AgentFleetRun, reason *string, isVisible bool) bool {
	if !isVisible {
		return true
	}
	work := fleetWork(run)
	work.WaitReason = reason
	*works = append(*works, *work)
	return false
}

// fleetState expects item.Waiting without the pull requests that wait for a merge.
func fleetState(item *model.AgentFleetItem, hasMerges bool) string {
	switch {
	case len(item.Failed) > 0 || item.IsHiddenFailed:
		return constants.AgentStateFailed
	case len(item.Waiting) > 0 || item.IsHiddenWaiting:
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

func isVisibleWork(viewer model.RunViewer, run *model.AgentFleetRun) bool {
	subject := model.RunSubject{Kind: run.Kind, IdProject: run.IdProject, IdOwner: run.IdOwner}
	return viewer.Access(subject) == model.RunAccessFull && (run.IsExecuting || !constants.IsPrivateRunKind(run.Kind))
}

// isParked tells whether the issue of the run is no longer assigned to the agent.
func isParked(run *model.AgentFleetRun) bool {
	return run.HasIssue && (run.IdAssignee == nil || *run.IdAssignee != run.IdUserAgent)
}

// waitReason returns nil for a run that does not wait for a person.
func waitReason(phase string, isPrClosed bool) *string {
	var reason string
	switch phase {
	case constants.PhaseAwaitingInput:
		reason = constants.WaitReasonAnswer
	case constants.PhaseAwaitingApproval:
		reason = constants.WaitReasonApproval
	case constants.PhasePrOpen:
		reason = constants.WaitReasonMerge
	case constants.PhaseFailed:
		if !isPrClosed {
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
	if constants.IsPrivateRunKind(run.Kind) {
		// All answers of a conversation share one run.
		elapsedMs = 0
	}
	return &model.AgentFleetWork{
		IdProject:         run.IdProject,
		IdIssuePublic:     run.IdIssuePublic,
		IssueTitle:        run.IssueTitle,
		IdRelease:         run.IdRelease,
		ReleaseName:       run.ReleaseName,
		IdConversation:    run.IdConversation,
		ConversationTitle: run.ConversationTitle,
		IdReport:          run.IdReport,
		ReportName:        run.ReportName,
		Stage:             run.Stage,
		ElapsedMs:         elapsedMs,
		RunningSince:      runningSince,
	}
}
