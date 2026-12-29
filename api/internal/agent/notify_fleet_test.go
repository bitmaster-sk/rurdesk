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

type fakeFleets struct {
	byUser map[int64][]*model.AgentFleetItem
	reads  int
	err    error
	onRead func()
}

func (f *fakeFleets) LoadVisibleProjectIdsByUsers(context.Context, []int64) (map[int64][]int64, error) {
	return map[int64][]int64{}, nil
}

func (f *fakeFleets) LoadForViewers(_ context.Context, viewers []model.RunViewer) ([][]*model.AgentFleetItem, error) {
	f.reads++
	if f.onRead != nil {
		f.onRead()
	}
	if f.err != nil {
		return nil, f.err
	}
	fleets := make([][]*model.AgentFleetItem, len(viewers))
	for i, viewer := range viewers {
		fleets[i] = append([]*model.AgentFleetItem{}, f.byUser[viewer.IdUser]...)
	}
	return fleets, nil
}

type sendHook struct {
	*notifytest.Recorder
	onSend func()
}

func (h *sendHook) Send(notice *notify.Notice) {
	if h.onSend != nil {
		h.onSend()
	}
	h.Recorder.Send(notice)
}

type notifierFixture struct {
	t             *testing.T
	fleets        *fakeFleets
	notifier      *sendHook
	fleetNotifier *FleetNotifier
}

func newNotifierFixture(t *testing.T, idsConnected ...int64) *notifierFixture {
	fleets := &fakeFleets{byUser: map[int64][]*model.AgentFleetItem{}}
	notifier := &sendHook{Recorder: &notifytest.Recorder{}}
	notifier.Connect(idsConnected...)
	return &notifierFixture{t: t, fleets: fleets, notifier: notifier, fleetNotifier: NewFleetNotifier(fleets, fleets, notifier)}
}

func (f *notifierFixture) tick() map[int64]model.AgentFleetNotice {
	f.t.Helper()
	require.NoError(f.t, f.fleetNotifier.TickOnce(context.Background()))
	payloads := map[int64]model.AgentFleetNotice{}
	for _, notice := range f.notifier.Drain() {
		assert.Equal(f.t, notify.SubjectAgentFleet, notice.Subject)
		assert.Equal(f.t, notify.ActionUpdate, notice.Action)
		require.NotZero(f.t, notice.IdUser, "an unaddressed notice reaches everybody")
		require.Empty(f.t, notice.IdsUser)
		require.NotContains(f.t, payloads, notice.IdUser)
		payloads[notice.IdUser] = notice.Payload.(model.AgentFleetNotice)
	}
	return payloads
}

func noticeItem(idAgent int64, state string) *model.AgentFleetItem {
	return &model.AgentFleetItem{IdUserAgent: idAgent, State: state, Waiting: []model.AgentFleetWork{}, Failed: []model.AgentFleetWork{}}
}

func fullNotice(agents ...*model.AgentFleetItem) model.AgentFleetNotice {
	return model.AgentFleetNotice{IsFull: true, Agents: append([]*model.AgentFleetItem{}, agents...), IdsRemoved: []int64{}}
}

func TestFleetNotifierSendsTheWholeFleetFirstAndThenOnlyChanges(t *testing.T) {
	f := newNotifierFixture(t, 1)
	first, second := noticeItem(5, constants.AgentStateIdle), noticeItem(6, constants.AgentStateIdle)
	f.fleets.byUser[1] = []*model.AgentFleetItem{first, second}

	assert.Equal(t, map[int64]model.AgentFleetNotice{1: fullNotice(first, second)}, f.tick())
	assert.Empty(t, f.tick(), "nothing changed")

	working := noticeItem(6, constants.AgentStateWorking)
	f.fleets.byUser[1] = []*model.AgentFleetItem{first, working}
	assert.Equal(t, map[int64]model.AgentFleetNotice{
		1: {Agents: []*model.AgentFleetItem{working}, IdsRemoved: []int64{}},
	}, f.tick())

	added := noticeItem(7, constants.AgentStateIdle)
	f.fleets.byUser[1] = []*model.AgentFleetItem{working, added}
	assert.Equal(t, map[int64]model.AgentFleetNotice{
		1: {Agents: []*model.AgentFleetItem{added}, IdsRemoved: []int64{5}},
	}, f.tick())
	assert.Empty(t, f.tick())
}

func TestFleetNotifierSendsAnEmptyFleetOnce(t *testing.T) {
	f := newNotifierFixture(t, 1)

	assert.Equal(t, map[int64]model.AgentFleetNotice{1: fullNotice()}, f.tick())
	assert.Empty(t, f.tick())
}

func TestFleetNotifierSendsEachUserTheirOwnFleet(t *testing.T) {
	f := newNotifierFixture(t, 1, 2)
	mine, theirs := noticeItem(5, constants.AgentStateIdle), noticeItem(5, constants.AgentStateWorking)
	f.fleets.byUser[1] = []*model.AgentFleetItem{mine}
	f.fleets.byUser[2] = []*model.AgentFleetItem{theirs}

	assert.Equal(t, map[int64]model.AgentFleetNotice{1: fullNotice(mine), 2: fullNotice(theirs)}, f.tick())
	assert.Equal(t, 1, f.fleets.reads, "one read serves everybody")

	f.fleets.byUser[2] = []*model.AgentFleetItem{mine}
	assert.Equal(t, map[int64]model.AgentFleetNotice{
		2: {Agents: []*model.AgentFleetItem{mine}, IdsRemoved: []int64{}},
	}, f.tick())
}

func TestFleetNotifierStartsOverAfterAReconnect(t *testing.T) {
	f := newNotifierFixture(t, 1)
	item := noticeItem(5, constants.AgentStateIdle)
	f.fleets.byUser[1] = []*model.AgentFleetItem{item}
	f.tick()

	f.notifier.Connect()
	assert.Empty(t, f.tick())
	assert.Equal(t, 1, f.fleets.reads, "nobody is connected")

	f.notifier.Connect(1)
	assert.Equal(t, map[int64]model.AgentFleetNotice{1: fullNotice(item)}, f.tick())
}

func TestFleetNotifierForgetForcesTheWholeFleet(t *testing.T) {
	item := noticeItem(5, constants.AgentStateIdle)
	full := map[int64]model.AgentFleetNotice{1: fullNotice(item)}
	setup := func() *notifierFixture {
		f := newNotifierFixture(t, 1)
		f.fleets.byUser[1] = []*model.AgentFleetItem{item}
		f.tick()
		return f
	}

	t.Run("between ticks", func(t *testing.T) {
		f := setup()
		f.fleetNotifier.Forget(1)
		assert.Equal(t, full, f.tick())
		assert.Empty(t, f.tick())
	})

	// Both run Forget on the goroutine of the tick: a lock held over the read or the send would deadlock.
	t.Run("during a read", func(t *testing.T) {
		f := setup()
		f.fleets.onRead = func() { f.fleetNotifier.Forget(1) }
		assert.Equal(t, full, f.tick())
	})

	t.Run("during a send", func(t *testing.T) {
		f := setup()
		f.fleetNotifier.Forget(1)
		f.notifier.onSend = func() { f.fleetNotifier.Forget(1) }
		assert.Equal(t, full, f.tick())
		f.notifier.onSend = nil
		assert.Equal(t, full, f.tick())
	})
}

func TestFleetNotifierSendsTheChangeAfterAFailedRead(t *testing.T) {
	f := newNotifierFixture(t, 1)
	f.fleets.byUser[1] = []*model.AgentFleetItem{noticeItem(5, constants.AgentStateIdle)}
	f.tick()
	working := noticeItem(5, constants.AgentStateWorking)
	f.fleets.byUser[1] = []*model.AgentFleetItem{working}

	f.fleets.err = errors.New("database is down")
	require.ErrorIs(t, f.fleetNotifier.TickOnce(context.Background()), f.fleets.err)
	assert.Empty(t, f.notifier.Drain())

	f.fleets.err = nil
	assert.Equal(t, map[int64]model.AgentFleetNotice{
		1: {Agents: []*model.AgentFleetItem{working}, IdsRemoved: []int64{}},
	}, f.tick())
}
