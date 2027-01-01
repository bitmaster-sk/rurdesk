package agent

import (
	"cmp"
	"context"
	"slices"
	"sync"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/rs/zerolog/log"
)

const (
	// runListCollectDelay joins the changes that one action makes with several writes.
	runListCollectDelay = 500 * time.Millisecond
	runListRetryDelay   = 5 * time.Second
	runListNoticeSize   = 100
)

type changedRunLoader interface {
	loadChangedRuns(ctx context.Context, change repository.AgentRunChange) ([]*listedRun, error)
}

// RunListNotifier sends changed runs to the connected users who may see them. It reads the database
// only after a repository reported a change.
type RunListNotifier struct {
	runs     changedRunLoader
	projects visibleProjectLoader
	notifier connectedNotifier

	wake    chan struct{}
	mu      sync.Mutex
	pending repository.AgentRunChange
}

func NewRunListNotifier(runs changedRunLoader, projects visibleProjectLoader, notifier connectedNotifier) *RunListNotifier {
	return &RunListNotifier{runs: runs, projects: projects, notifier: notifier, wake: make(chan struct{}, 1)}
}

// AgentRunsChanged only remembers the change, so the write that made it does not wait for a query.
func (n *RunListNotifier) AgentRunsChanged(change repository.AgentRunChange) {
	n.mu.Lock()
	n.pending = joinChanges(n.pending, change)
	n.mu.Unlock()
	select {
	case n.wake <- struct{}{}:
	default:
	}
}

func (n *RunListNotifier) Start(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-n.wake:
		}
		for delay := runListCollectDelay; ; delay = runListRetryDelay {
			select {
			case <-ctx.Done():
				return
			case <-time.After(delay):
			}
			err := n.SendChanges(ctx)
			if err == nil {
				break
			}
			log.Error().Err(err).Msg("run list notifier: sending changes failed")
		}
	}
}

// SendChanges sends the changes reported so far and keeps them for the next call when it fails.
func (n *RunListNotifier) SendChanges(ctx context.Context) error {
	n.mu.Lock()
	change := n.pending
	n.pending = repository.AgentRunChange{}
	n.mu.Unlock()

	idsUser := n.notifier.ConnectedUserIds()
	if change.IsEmpty() || len(idsUser) == 0 {
		return nil
	}
	if err := n.send(ctx, idsUser, normalizeChange(change)); err != nil {
		n.mu.Lock()
		n.pending = joinChanges(change, n.pending)
		n.mu.Unlock()
		return err
	}
	return nil
}

func (n *RunListNotifier) send(ctx context.Context, idsUser []int64, change repository.AgentRunChange) error {
	runs, err := n.runs.loadChangedRuns(ctx, change)
	if err != nil {
		return err
	}
	if len(runs) == 0 && len(change.Deleted) == 0 && len(change.Lost) == 0 {
		return nil
	}
	idsProject, err := n.projects.LoadVisibleProjectIdsByUsers(ctx, idsUser)
	if err != nil {
		return err
	}
	for _, idUser := range idsUser {
		n.sendTo(model.RunViewer{IdUser: idUser, IdsProject: idsProject[idUser]}, runs, change)
	}
	return nil
}

func (n *RunListNotifier) sendTo(viewer model.RunViewer, runs []*listedRun, change repository.AgentRunChange) {
	items := []*model.AgentRunListItem{}
	idsRemoved := []int64{}
	for _, lost := range change.Lost {
		if slices.Contains(lost.IdsUser, viewer.IdUser) && !slices.Contains(viewer.IdsProject, lost.IdProject) {
			idsRemoved = append(idsRemoved, lost.IdsRun...)
		}
	}
	for _, run := range change.Deleted {
		if viewer.Access(run.RunSubject) == model.RunAccessFull {
			idsRemoved = append(idsRemoved, run.IdRun)
		}
	}
	for _, run := range runs {
		isDeleted := slices.ContainsFunc(change.Deleted, func(other repository.DeletedAgentRun) bool { return other.IdRun == run.row.IdRun })
		if isDeleted || !run.isVisible(viewer) {
			continue
		}
		items = append(items, run.item(viewer))
	}
	for len(items) > 0 || len(idsRemoved) > 0 {
		size := min(len(items), runListNoticeSize)
		n.notifier.Send(&notify.Notice{
			IdUser:  viewer.IdUser,
			Subject: notify.SubjectAgentRunList,
			Action:  notify.ActionUpdate,
			Payload: model.AgentRunListNotice{Runs: items[:size], IdsRemoved: idsRemoved},
		})
		items, idsRemoved = items[size:], []int64{}
	}
}

func joinChanges(a, b repository.AgentRunChange) repository.AgentRunChange {
	return repository.AgentRunChange{
		IdsRun:     slices.Concat(a.IdsRun, b.IdsRun),
		IdsIssue:   slices.Concat(a.IdsIssue, b.IdsIssue),
		IdsRelease: slices.Concat(a.IdsRelease, b.IdsRelease),
		IdsReport:  slices.Concat(a.IdsReport, b.IdsReport),
		IdsState:   slices.Concat(a.IdsState, b.IdsState),
		Deleted:    slices.Concat(a.Deleted, b.Deleted),
		Lost:       slices.Concat(a.Lost, b.Lost),
	}
}

// normalizeChange names everything once.
func normalizeChange(change repository.AgentRunChange) repository.AgentRunChange {
	for _, ids := range []*[]int64{&change.IdsRun, &change.IdsIssue, &change.IdsRelease, &change.IdsReport, &change.IdsState} {
		sorted := slices.Clone(*ids)
		slices.Sort(sorted)
		*ids = slices.Compact(sorted)
	}
	byRun := func(a, b repository.DeletedAgentRun) int { return cmp.Compare(a.IdRun, b.IdRun) }
	change.Deleted = slices.SortedFunc(slices.Values(change.Deleted), byRun)
	change.Deleted = slices.CompactFunc(change.Deleted, func(a, b repository.DeletedAgentRun) bool { return a.IdRun == b.IdRun })
	return change
}
