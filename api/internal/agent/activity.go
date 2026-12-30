package agent

import (
	"context"
	"strings"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

type activityRepository interface {
	LoadActivityEvents(ctx context.Context, idsProject []int64, filter model.AgentActivityFilter) ([]*model.AgentActivityEvent, error)
	LoadActivityEvent(ctx context.Context, idEvent int64) (*model.AgentActivityEvent, error)
}

type ActivityReader struct {
	repo activityRepository
}

func NewActivityReader(repo activityRepository) *ActivityReader {
	return &ActivityReader{repo: repo}
}

// LoadActivity returns a page of events and the last event of the page when older ones follow.
func (a *ActivityReader) LoadActivity(ctx context.Context, viewer model.RunViewer, filter model.AgentActivityFilter) ([]*model.AgentActivityItem, *int64, error) {
	limit := filter.Limit
	filter.Limit++
	events, err := a.repo.LoadActivityEvents(ctx, viewer.IdsProject, filter)
	if err != nil {
		return nil, nil, err
	}
	var idEventLast *int64
	if len(events) > limit {
		events = events[:limit]
		idEventLast = &events[limit-1].IdEvent
	}
	items := []*model.AgentActivityItem{}
	for _, event := range events {
		if canSeeActivity(viewer, event) {
			items = append(items, activityItem(event))
		}
	}
	return items, idEventLast, nil
}

func canSeeActivity(viewer model.RunViewer, event *model.AgentActivityEvent) bool {
	return viewer.Access(model.RunSubject{Kind: event.Kind, IdProject: event.IdProject}) == model.RunAccessFull
}

func activityItem(event *model.AgentActivityEvent) *model.AgentActivityItem {
	return &model.AgentActivityItem{
		IdEvent:       event.IdEvent,
		CreatedAt:     event.CreatedAt,
		Type:          activityType(event),
		Stage:         event.Stage,
		IdUserAgent:   event.IdUserAgent,
		IdUser:        event.IdUser,
		IdProject:     event.IdProject,
		IdIssuePublic: event.IdIssuePublic,
		IssueTitle:    event.IssueTitle,
		IdRelease:     event.IdRelease,
		ReleaseName:   event.ReleaseName,
	}
}

func activityType(event *model.AgentActivityEvent) string {
	from, to, reason := valueOrEmpty(event.FromPhase), valueOrEmpty(event.ToPhase), valueOrEmpty(event.Reason)
	isPrOpen := from == constants.PhasePrOpen
	switch to {
	case constants.PhaseAwaitingInput, constants.PhaseAwaitingApproval, constants.PhasePrOpen:
		isStopped := from == constants.PhaseFailed || from == constants.PhaseCancelled
		if isStopped && !isCompletion(reason) {
			return constants.AgentActivityResumed
		}
		return map[string]string{
			constants.PhaseAwaitingInput:    constants.AgentActivityWaitingAnswer,
			constants.PhaseAwaitingApproval: constants.AgentActivityWaitingApproval,
			constants.PhasePrOpen:           constants.AgentActivityPrReady,
		}[to]
	case constants.PhaseFailed:
		if isPrOpen {
			return constants.AgentActivityPrClosed
		}
		return constants.AgentActivityFailed
	case constants.PhaseDone:
		if isPrOpen {
			return constants.AgentActivityPrMerged
		}
		return constants.AgentActivityDone
	case constants.PhaseCancelled:
		return constants.AgentActivityCancelled
	case constants.PhaseQueued:
		if reason == constants.RunEventFeedbackSent {
			return constants.AgentActivityFeedbackSent
		}
		return constants.AgentActivityQueued
	case constants.PhaseInProgress:
		switch {
		case from == constants.PhaseAwaitingApproval:
			return constants.AgentActivityApproved
		case from == constants.PhaseQueued:
			return constants.AgentActivityStarted
		case event.ActorType == constants.ActorTypeAgent:
			return constants.AgentActivityStageCompleted
		}
	}
	return constants.AgentActivityOther
}

// isCompletion tells whether the agent finished a stage, possibly only after its run had failed.
func isCompletion(reason string) bool {
	return reason == constants.RunEventPrOpened || strings.HasPrefix(reason, constants.RunEventCompleteStagePrefix)
}

func valueOrEmpty(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}
