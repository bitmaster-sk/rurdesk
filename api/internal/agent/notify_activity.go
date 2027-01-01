package agent

import (
	"context"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/rs/zerolog/log"
)

type ActivityNotifier struct {
	activity *ActivityReader
	projects visibleProjectLoader
	notifier connectedNotifier
}

func NewActivityNotifier(activity *ActivityReader, projects visibleProjectLoader, notifier connectedNotifier) *ActivityNotifier {
	return &ActivityNotifier{activity: activity, projects: projects, notifier: notifier}
}

// AgentRunEventCommitted tells the connected users who may see the run about its event.
func (n *ActivityNotifier) AgentRunEventCommitted(ctx context.Context, idEvent int64) {
	if err := n.send(ctx, idEvent); err != nil {
		log.Error().Err(err).Int64("idEvent", idEvent).Msg("agent activity notice failed")
	}
}

func (n *ActivityNotifier) send(ctx context.Context, idEvent int64) error {
	idsConnected := n.notifier.ConnectedUserIds()
	if len(idsConnected) == 0 {
		return nil
	}
	event, err := n.activity.repo.LoadActivityEvent(ctx, idEvent)
	if err != nil || event == nil {
		return err
	}
	idsProject, err := n.projects.LoadVisibleProjectIdsByUsers(ctx, idsConnected)
	if err != nil {
		return err
	}
	idsUser := []int64{}
	for _, idUser := range idsConnected {
		if canSeeActivity(model.RunViewer{IdUser: idUser, IdsProject: idsProject[idUser]}, event) {
			idsUser = append(idsUser, idUser)
		}
	}
	// A notice without recipients goes to everyone.
	if len(idsUser) == 0 {
		return nil
	}
	n.notifier.Send(&notify.Notice{
		IdsUser: idsUser,
		Subject: notify.SubjectAgentActivity,
		Action:  notify.ActionCreate,
		Payload: activityItem(event),
	})
	return nil
}
