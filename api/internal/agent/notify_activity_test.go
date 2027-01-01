package agent

import (
	"context"
	"errors"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakeActivity struct {
	event         *model.AgentActivityEvent
	err           error
	projectsErr   error
	projectByUser map[int64][]int64
	reads         int
}

func (f *fakeActivity) LoadActivityEvents(context.Context, []int64, model.AgentActivityFilter) ([]*model.AgentActivityEvent, error) {
	return nil, errors.New("a notice reads one event")
}

func (f *fakeActivity) LoadActivityEvent(context.Context, int64) (*model.AgentActivityEvent, error) {
	f.reads++
	return f.event, f.err
}

func (f *fakeActivity) LoadVisibleProjectIdsByUsers(context.Context, []int64) (map[int64][]int64, error) {
	f.reads++
	return f.projectByUser, f.projectsErr
}

func issueActivity() *model.AgentActivityEvent {
	idProject, to := int64(1), constants.PhaseCancelled
	return &model.AgentActivityEvent{IdEvent: 42, ToPhase: &to, Kind: constants.RunKindIssue, IdProject: &idProject, IdUserAgent: 9}
}

func notifyActivity(fake *fakeActivity, idsConnected ...int64) []*notify.Notice {
	recorder := &notifytest.Recorder{}
	recorder.Connect(idsConnected...)
	NewActivityNotifier(NewActivityReader(fake), fake, recorder).AgentRunEventCommitted(context.Background(), 42)
	return recorder.Notices()
}

func TestActivityNotifier_SendsOneNoticeToTheMembersOfTheProject(t *testing.T) {
	notices := notifyActivity(&fakeActivity{
		event:         issueActivity(),
		projectByUser: map[int64][]int64{5: {1}, 6: {2}, 7: {2, 1}},
	}, 5, 6, 7, 8)

	require.Len(t, notices, 1)
	assert.Equal(t, []int64{5, 7}, notices[0].IdsUser)
	assert.Equal(t, notify.SubjectAgentActivity, notices[0].Subject)
	assert.Equal(t, notify.ActionCreate, notices[0].Action)
	item := notices[0].Payload.(*model.AgentActivityItem)
	assert.Equal(t, int64(42), item.IdEvent)
	assert.Equal(t, constants.AgentActivityCancelled, item.Type)
}

func TestActivityNotifier_ReadsNothingWhenNobodyIsConnected(t *testing.T) {
	fake := &fakeActivity{event: issueActivity()}

	assert.Empty(t, notifyActivity(fake))
	assert.Zero(t, fake.reads)
}

// A notice without recipients would reach every connected user.
func TestActivityNotifier_SendsNothingWithoutARecipient(t *testing.T) {
	private := issueActivity()
	private.Kind = constants.RunKindChat
	tests := map[string]*fakeActivity{
		"nobody sees the project": {event: issueActivity(), projectByUser: map[int64][]int64{5: {2}}},
		"nobody has a project":    {event: issueActivity(), projectByUser: map[int64][]int64{}},
		"private run":             {event: private, projectByUser: map[int64][]int64{5: {1}}},
		"event is not activity":   {projectByUser: map[int64][]int64{5: {1}}},
		"event cannot be read":    {err: errors.New("boom"), projectByUser: map[int64][]int64{5: {1}}},
		"projects cannot be read": {event: issueActivity(), projectsErr: errors.New("boom")},
	}
	for name, fake := range tests {
		t.Run(name, func(t *testing.T) {
			assert.Empty(t, notifyActivity(fake, 5))
		})
	}
}
