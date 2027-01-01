package agent

import (
	"context"
	"errors"
	"slices"
	"testing"
	"testing/synctest"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	listOwner    int64 = fleetViewer
	listMember   int64 = 8
	listOutsider int64 = 10
)

// fakeRunList returns the stored runs whose ids are asked for and remembers every question.
type fakeRunList struct {
	rows     map[int64]*model.AgentRunListRow
	asked    []repository.AgentRunChange
	err      error
	whenRead func()
}

func (f *fakeRunList) loadChangedRuns(_ context.Context, change repository.AgentRunChange) ([]*listedRun, error) {
	f.asked = append(f.asked, change)
	if f.whenRead != nil {
		f.whenRead()
	}
	if f.err != nil {
		return nil, f.err
	}
	listed := []*listedRun{}
	for _, idRun := range change.IdsRun {
		if row := f.rows[idRun]; row != nil {
			listed = append(listed, &listedRun{row: row})
		}
	}
	return listed, nil
}

type fakeVisibleProjects struct{ calls int }

func (f *fakeVisibleProjects) LoadVisibleProjectIdsByUsers(context.Context, []int64) (map[int64][]int64, error) {
	f.calls++
	return map[int64][]int64{listOwner: {fleetVisible}, listMember: {fleetVisible}, listOutsider: {fleetHidden}}, nil
}

type runListFixture struct {
	runs     *fakeRunList
	projects *fakeVisibleProjects
	recorder *notifytest.Recorder
	notifier *RunListNotifier
}

func newRunListFixture(rows ...*model.AgentRunListRow) *runListFixture {
	fx := &runListFixture{runs: &fakeRunList{rows: map[int64]*model.AgentRunListRow{}}, projects: &fakeVisibleProjects{}, recorder: &notifytest.Recorder{}}
	for _, row := range rows {
		fx.runs.rows[row.IdRun] = row
	}
	fx.recorder.Connect(listOwner, listMember, listOutsider)
	fx.notifier = NewRunListNotifier(fx.runs, fx.projects, fx.recorder)
	return fx
}

type sentRuns struct {
	IdsRun     []int64
	IdsRemoved []int64
}

// sent returns what each user got since the last call.
func (fx *runListFixture) sent(t *testing.T) map[int64]sentRuns {
	t.Helper()
	byUser := map[int64]sentRuns{}
	for _, notice := range fx.recorder.Drain() {
		assert.Equal(t, notify.SubjectAgentRunList, notice.Subject)
		assert.Equal(t, notify.ActionUpdate, notice.Action)
		require.NotZero(t, notice.IdUser, "a notice without a recipient goes to everyone")
		payload := notice.Payload.(model.AgentRunListNotice)
		assert.NotNil(t, payload.Runs)
		assert.NotNil(t, payload.IdsRemoved)
		assert.LessOrEqual(t, len(payload.Runs), 100)
		got := byUser[notice.IdUser]
		for _, run := range payload.Runs {
			got.IdsRun = append(got.IdsRun, run.IdRun)
		}
		got.IdsRemoved = append(got.IdsRemoved, payload.IdsRemoved...)
		byUser[notice.IdUser] = got
	}
	return byUser
}

func (fx *runListFixture) send(t *testing.T, changes ...repository.AgentRunChange) map[int64]sentRuns {
	t.Helper()
	for _, change := range changes {
		fx.notifier.AgentRunsChanged(change)
	}
	require.NoError(t, fx.notifier.SendChanges(context.Background()))
	return fx.sent(t)
}

func changedRuns(idsRun ...int64) repository.AgentRunChange {
	return repository.AgentRunChange{IdsRun: idsRun}
}

func deletedRun(idRun int64, kind string, idProject, idOwner *int64) repository.AgentRunChange {
	return repository.AgentRunChange{Deleted: []repository.DeletedAgentRun{
		{IdRun: idRun, RunSubject: model.RunSubject{Kind: kind, IdProject: idProject, IdOwner: idOwner}},
	}}
}

func TestRunListNotifierSendsARunToWhoSeesIt(t *testing.T) {
	fx := newRunListFixture(runRow(constants.PhaseQueued))

	assert.Equal(t, map[int64]sentRuns{listOwner: {IdsRun: []int64{1}}, listMember: {IdsRun: []int64{1}}}, fx.send(t, changedRuns(1)))
	assert.Empty(t, fx.send(t), "nothing changed")
	assert.Len(t, fx.runs.asked, 1)

	fx.runs.rows[1] = runRow(constants.PhaseDone)
	fx.notifier.AgentRunsChanged(changedRuns(1))
	require.NoError(t, fx.notifier.SendChanges(context.Background()))
	assert.True(t, fx.recorder.Drain()[0].Payload.(model.AgentRunListNotice).Runs[0].IsFinished)
}

func TestRunListNotifierSendsAPrivateRunOnlyToItsOwner(t *testing.T) {
	fx := newRunListFixture(privateRow("chat", constants.PhaseInProgress, executingRow))
	assert.Equal(t, map[int64]sentRuns{listOwner: {IdsRun: []int64{3}}}, fx.send(t, changedRuns(3)))

	fx.runs.rows[3] = privateRow("chat", constants.PhaseAwaitingInput)
	assert.Equal(t, map[int64]sentRuns{listOwner: {IdsRun: []int64{3}}}, fx.send(t, changedRuns(3)), "the answer ended")

	fx.runs.rows[3] = privateRow("chat", constants.PhaseCancelled)
	assert.Equal(t, map[int64]sentRuns{listOwner: {IdsRun: []int64{3}}}, fx.send(t, changedRuns(3)), "it is cancelled")

	assert.Equal(t, map[int64]sentRuns{listOwner: {IdsRemoved: []int64{3}}},
		fx.send(t, deletedRun(3, "report", fleetId(fleetVisible), fleetId(listOwner))))
}

func TestRunListNotifierTellsAboutADeletedRunOnlyWhoSawIt(t *testing.T) {
	fx := newRunListFixture(runRow(constants.PhaseQueued))
	want := map[int64]sentRuns{listOwner: {IdsRemoved: []int64{1}}, listMember: {IdsRemoved: []int64{1}}}
	deleted := deletedRun(1, "issue", fleetId(fleetVisible), nil)

	assert.Equal(t, want, fx.send(t, changedRuns(1), deleted), "the deletion wins")
	assert.Equal(t, want, fx.send(t, deleted, changedRuns(1)), "the deletion wins")
	assert.Empty(t, fx.send(t, changedRuns(77)), "nobody told that the run was deleted")
}

func TestRunListNotifierRemovesTheRunsOfALostProject(t *testing.T) {
	fx := newRunListFixture(runRow(constants.PhaseQueued))
	lost := func(idProject int64, idsUser ...int64) repository.AgentRunChange {
		return repository.AgentRunChange{Lost: []repository.LostAgentRuns{{IdProject: idProject, IdsUser: idsUser, IdsRun: []int64{1, 2}}}}
	}

	assert.Equal(t, map[int64]sentRuns{listOutsider: {IdsRemoved: []int64{1, 2}}},
		fx.send(t, lost(fleetVisible, listMember, listOutsider)), "the member still sees the project")
	assert.Equal(t, map[int64]sentRuns{listOwner: {IdsRun: []int64{1}}, listMember: {IdsRun: []int64{1}}, listOutsider: {IdsRemoved: []int64{1, 2}}},
		fx.send(t, changedRuns(1), lost(fleetVisible, listOutsider)))
	assert.Empty(t, fx.send(t, lost(fleetVisible, listMember)))
}

func TestRunListNotifierJoinsTheChangesOfOneRun(t *testing.T) {
	fx := newRunListFixture(runRow(constants.PhaseQueued), releaseRow(constants.PhaseQueued))

	got := fx.send(t, changedRuns(1), changedRuns(2, 1), repository.AgentRunChange{IdsIssue: []int64{5}, IdsState: []int64{6}},
		repository.AgentRunChange{IdsIssue: []int64{5}, IdsRelease: []int64{7}, IdsReport: []int64{8}})

	assert.Equal(t, sentRuns{IdsRun: []int64{1, 2}}, got[listMember])
	assert.Equal(t, []repository.AgentRunChange{{
		IdsRun: []int64{1, 2}, IdsIssue: []int64{5}, IdsRelease: []int64{7}, IdsReport: []int64{8}, IdsState: []int64{6},
	}}, fx.runs.asked)
}

func TestRunListNotifierSplitsManyRuns(t *testing.T) {
	fx := newRunListFixture()
	idsRun := []int64{}
	for idRun := int64(1); idRun <= 201; idRun++ {
		row := runRow(constants.PhaseQueued)
		row.IdRun = idRun
		fx.runs.rows[idRun] = row
		idsRun = append(idsRun, idRun)
	}
	fx.recorder.Connect(listMember)

	fx.notifier.AgentRunsChanged(changedRuns(idsRun...))
	fx.notifier.AgentRunsChanged(deletedRun(500, "issue", fleetId(fleetVisible), nil))
	require.NoError(t, fx.notifier.SendChanges(context.Background()))

	assert.Len(t, fx.recorder.Notices(), 3)
	assert.Equal(t, map[int64]sentRuns{listMember: {IdsRun: idsRun, IdsRemoved: []int64{500}}}, fx.sent(t))
}

func TestRunListNotifierReadsNothingInVain(t *testing.T) {
	fx := newRunListFixture()
	fx.recorder.Connect()
	assert.Empty(t, fx.send(t, changedRuns(1)))
	assert.Empty(t, fx.runs.asked, "nobody is connected")

	fx.recorder.Connect(listMember)
	assert.Empty(t, fx.send(t), "the change was dropped")
	assert.Empty(t, fx.send(t, repository.AgentRunChange{IdsIssue: []int64{5}}))
	assert.Len(t, fx.runs.asked, 1)
	assert.Zero(t, fx.projects.calls, "an issue without a run")
}

func TestRunListNotifierWaitsAndCollects(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		fx := newRunListFixture(runRow(constants.PhaseQueued), releaseRow(constants.PhaseQueued))
		go fx.notifier.Start(t.Context())
		time.Sleep(time.Hour)
		assert.Empty(t, fx.runs.asked, "it sleeps until something changes")

		fx.notifier.AgentRunsChanged(changedRuns(1))
		time.Sleep(runListCollectDelay / 2)
		fx.notifier.AgentRunsChanged(changedRuns(2))
		synctest.Wait()
		assert.Empty(t, fx.recorder.Notices())
		time.Sleep(runListCollectDelay)
		synctest.Wait()
		assert.Equal(t, sentRuns{IdsRun: []int64{1, 2}}, fx.sent(t)[listMember])
		assert.Len(t, fx.runs.asked, 1)
	})
}

func TestRunListNotifierSendsAChangeThatComesWhileItReads(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		fx := newRunListFixture(runRow(constants.PhaseQueued))
		fx.runs.whenRead = func() {
			fx.runs.whenRead = nil
			fx.notifier.AgentRunsChanged(changedRuns(1))
		}
		go fx.notifier.Start(t.Context())

		fx.notifier.AgentRunsChanged(changedRuns(1))
		time.Sleep(3 * runListCollectDelay)
		synctest.Wait()

		assert.Len(t, fx.runs.asked, 2)
		assert.Equal(t, []int64{1, 1}, fx.sent(t)[listMember].IdsRun)
	})
}

func TestRunListNotifierRepeatsAFailedRead(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		fx := newRunListFixture(runRow(constants.PhaseQueued), releaseRow(constants.PhaseQueued))
		fx.runs.err = errors.New("database is down")
		go fx.notifier.Start(t.Context())

		fx.notifier.AgentRunsChanged(changedRuns(1))
		fx.notifier.AgentRunsChanged(deletedRun(9, "issue", fleetId(fleetVisible), nil))
		time.Sleep(runListCollectDelay)
		synctest.Wait()
		assert.Empty(t, fx.recorder.Notices())
		fx.runs.err = nil
		fx.notifier.AgentRunsChanged(changedRuns(2))
		time.Sleep(runListRetryDelay)
		synctest.Wait()

		got := fx.sent(t)[listMember]
		assert.True(t, slices.Contains(got.IdsRemoved, 9))
		assert.Equal(t, []int64{1, 2}, got.IdsRun)
	})
}
