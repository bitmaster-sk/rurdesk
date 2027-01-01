package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

var (
	oldStartedAt = time.Date(2026, 1, 5, 8, 0, 0, 0, time.UTC)
	oldClosedAt  = time.Date(2026, 1, 9, 16, 0, 0, 0, time.UTC)
)

// stateTimesProject has two states of every class.
type stateTimesProject struct {
	t                       *testing.T
	app                     *issue.Application
	token                   string
	idProject               int64
	start, middle, final    int64
	start2, middle2, final2 int64
	idIssuePublic, idIssue  int64
}

func newStateTimesProject(t *testing.T, name string) *stateTimesProject {
	t.Helper()
	app := Setup(t)
	token := Token(t, app)
	p := &stateTimesProject{t: t, app: app, token: token, idProject: createProject(t, app, token, name)}
	p.start, p.start2 = p.createState("S1", true, false), p.createState("S2", true, false)
	p.middle, p.middle2 = p.createState("M1", false, false), p.createState("M2", false, false)
	// A state flagged both ways is final.
	p.final, p.final2 = p.createState("F1", false, true), p.createState("F2", true, true)
	return p
}

func (p *stateTimesProject) createState(name string, start, final bool) int64 {
	p.t.Helper()
	body, err := json.Marshal(model.CreateStateReq{IdProject: p.idProject, Name: name, Start: start, Final: final})
	require.NoError(p.t, err)
	res := Request(p.t, p.app, "POST", "/api/private/state", string(body), p.token)
	require.Equal(p.t, http.StatusOK, res.StatusCode)
	var state model.State
	require.NoError(p.t, json.NewDecoder(res.Body).Decode(&state))
	return state.IdState
}

// createIssue creates an issue in the state, or without one, and remembers it as the current issue.
func (p *stateTimesProject) createIssue(idState *int64) {
	p.t.Helper()
	body, err := json.Marshal(model.CreateIssueReq{IdProject: p.idProject, IdState: idState, Title: "times", Description: "x"})
	require.NoError(p.t, err)
	res := Request(p.t, p.app, "POST", "/api/private/project/"+itoa(p.idProject)+"/issue", string(body), p.token)
	require.Equal(p.t, http.StatusOK, res.StatusCode)
	var created model.Issue
	require.NoError(p.t, json.NewDecoder(res.Body).Decode(&created))
	p.idIssuePublic, p.idIssue = created.IdIssuePublic, created.IdIssue
}

func (p *stateTimesProject) setTimes(startedAt, closedAt *time.Time) {
	p.t.Helper()
	_, err := p.app.Pool.Exec(context.Background(),
		`UPDATE issues.issue SET started_at = $2, closed_at = $3 WHERE id_issue = $1`, p.idIssue, startedAt, closedAt)
	require.NoError(p.t, err)
}

func (p *stateTimesProject) times() (startedAt, closedAt *time.Time) {
	p.t.Helper()
	require.NoError(p.t, p.app.Pool.QueryRow(context.Background(),
		`SELECT started_at, closed_at FROM issues.issue WHERE id_issue = $1`, p.idIssue).Scan(&startedAt, &closedAt))
	return startedAt, closedAt
}

func (p *stateTimesProject) patch(body string) {
	p.t.Helper()
	res := patchIssue(p.t, p.app, p.token, p.idProject, p.idIssuePublic, body)
	require.Equal(p.t, http.StatusOK, res.StatusCode)
}

func (p *stateTimesProject) moveTo(idState *int64) {
	p.t.Helper()
	body, err := json.Marshal(map[string]any{"idState": idState})
	require.NoError(p.t, err)
	p.patch(string(body))
}

func (p *stateTimesProject) editFlags(idState int64, start, final bool) {
	p.t.Helper()
	for _, state := range loadProjectStates(p.t, p.app, p.token, p.idProject) {
		if state.IdState == idState {
			editState(p.t, p.app, p.token, model.EditStateReq{
				IdState: idState, IdProject: p.idProject, Name: state.Name, Start: start, Final: final, OrderRank: state.OrderRank,
			})
			return
		}
	}
	p.t.Fatalf("state %d is not in the project", idState)
}

func (p *stateTimesProject) deleteState(idState int64, migrateTo string) {
	p.t.Helper()
	res := Request(p.t, p.app, "DELETE", stateDeleteURL(idState, p.idProject, "migrateTo="+migrateTo), "", p.token)
	require.Equal(p.t, http.StatusOK, res.StatusCode)
}

func requireNow(t *testing.T, at *time.Time, msg string) {
	t.Helper()
	require.NotNil(t, at, msg)
	require.WithinDuration(t, time.Now().UTC(), *at, time.Minute, msg)
}

const (
	timeNone = "none"
	timeOld  = "old"
	timeNow  = "now"
)

func requireTime(t *testing.T, want string, old time.Time, at *time.Time, msg string) {
	t.Helper()
	switch want {
	case timeNone:
		require.Nil(t, at, msg)
	case timeOld:
		require.NotNil(t, at, msg)
		require.Equal(t, old, at.UTC(), msg)
	case timeNow:
		requireNow(t, at, msg)
	}
}

func TestIssueStateTimes_Create(t *testing.T) {
	p := newStateTimesProject(t, "state-times-create")
	for _, tc := range []struct {
		name            string
		idState         *int64
		started, closed string
	}{
		{"start", &p.start, timeNone, timeNone},
		{"middle", &p.middle, timeNow, timeNone},
		{"final", &p.final, timeNone, timeNow},
		{"start and final", &p.final2, timeNone, timeNow},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p.createIssue(tc.idState)
			startedAt, closedAt := p.times()
			requireTime(t, tc.started, oldStartedAt, startedAt, "started_at")
			requireTime(t, tc.closed, oldClosedAt, closedAt, "closed_at")
		})
	}
}

func TestIssueStateTimes_Transitions(t *testing.T) {
	p := newStateTimesProject(t, "state-times-transitions")
	for _, tc := range []struct {
		name                 string
		from, to             *int64
		hadStarted           bool
		hadClosed            bool
		wantStart, wantClose string
	}{
		{"start to middle", &p.start, &p.middle, false, false, timeNow, timeNone},
		{"start to middle again", &p.start, &p.middle, true, false, timeOld, timeNone},
		{"start to final", &p.start, &p.final, false, false, timeNone, timeNow},
		{"start to start", &p.start, &p.start2, false, false, timeNone, timeNone},
		{"no state to middle", nil, &p.middle, false, false, timeNow, timeNone},
		{"no state to final", nil, &p.final, false, false, timeNone, timeNow},
		{"middle to final", &p.middle, &p.final, true, false, timeOld, timeNow},
		{"middle to start", &p.middle, &p.start, true, false, timeOld, timeNone},
		{"middle to middle", &p.middle, &p.middle2, true, false, timeOld, timeNone},
		{"middle to middle without a start", &p.middle, &p.middle2, false, false, timeNone, timeNone},
		{"middle to middle with a stale close", &p.middle, &p.middle2, true, true, timeOld, timeNone},
		{"middle to no state", &p.middle, nil, true, false, timeOld, timeNone},
		{"final to middle", &p.final, &p.middle, true, true, timeOld, timeNone},
		{"final to middle without a start", &p.final, &p.middle, false, true, timeNow, timeNone},
		{"final to start", &p.final, &p.start, true, true, timeOld, timeNone},
		{"final to no state", &p.final, nil, true, true, timeOld, timeNone},
		{"final to final", &p.final, &p.final2, true, true, timeOld, timeOld},
		{"final to final without a close", &p.final, &p.final2, true, false, timeOld, timeNone},
		{"final to itself", &p.final, &p.final, true, true, timeOld, timeOld},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p.createIssue(tc.from)
			if tc.from == nil {
				p.moveTo(nil)
			}
			var startedAt, closedAt *time.Time
			if tc.hadStarted {
				startedAt = &oldStartedAt
			}
			if tc.hadClosed {
				closedAt = &oldClosedAt
			}
			p.setTimes(startedAt, closedAt)

			p.moveTo(tc.to)

			startedAt, closedAt = p.times()
			requireTime(t, tc.wantStart, oldStartedAt, startedAt, "started_at")
			requireTime(t, tc.wantClose, oldClosedAt, closedAt, "closed_at")
		})
	}
}

func TestIssueStateTimes_OtherEditKeepsThem(t *testing.T) {
	p := newStateTimesProject(t, "state-times-other-edit")
	p.createIssue(&p.final)
	p.setTimes(&oldStartedAt, &oldClosedAt)

	p.patch(`{"title":"renamed"}`)

	startedAt, closedAt := p.times()
	requireTime(t, timeOld, oldStartedAt, startedAt, "started_at")
	requireTime(t, timeOld, oldClosedAt, closedAt, "closed_at")
}

func TestIssueStateTimes_BulkEdit(t *testing.T) {
	p := newStateTimesProject(t, "state-times-bulk")
	type seeded struct{ idIssue, idPublic int64 }
	seed := func(idState int64, startedAt, closedAt *time.Time) seeded {
		p.createIssue(&idState)
		p.setTimes(startedAt, closedAt)
		return seeded{p.idIssue, p.idIssuePublic}
	}
	opened := seed(p.start, nil, nil)
	inWork := seed(p.middle, &oldStartedAt, nil)
	closed := seed(p.final, &oldStartedAt, &oldClosedAt)
	untouched := seed(p.final, &oldStartedAt, &oldClosedAt)

	res := Request(t, p.app, "PATCH", "/api/private/project/"+itoa(p.idProject)+"/issue/batch", fmt.Sprintf(
		`{"issues":[{"idIssuePublic":%d,"idState":%d},{"idIssuePublic":%d,"idState":%d},{"idIssuePublic":%d,"idState":%d},{"idIssuePublic":%d,"estimated":60}]}`,
		opened.idPublic, p.middle, inWork.idPublic, p.final, closed.idPublic, p.middle, untouched.idPublic), p.token)
	require.Equal(t, http.StatusOK, res.StatusCode)

	for _, tc := range []struct {
		issue                seeded
		wantStart, wantClose string
	}{
		{opened, timeNow, timeNone},
		{inWork, timeOld, timeNow},
		{closed, timeOld, timeNone},
		{untouched, timeOld, timeOld},
	} {
		p.idIssue = tc.issue.idIssue
		startedAt, closedAt := p.times()
		requireTime(t, tc.wantStart, oldStartedAt, startedAt, "started_at")
		requireTime(t, tc.wantClose, oldClosedAt, closedAt, "closed_at")
	}
}

func TestIssueStateTimes_AcceptedProjectDraft(t *testing.T) {
	p := newStateTimesProject(t, "state-times-draft")
	res := Request(t, p.app, "POST", "/api/private/project/"+itoa(p.idProject)+"/project-builder/accept", fmt.Sprintf(
		`{"issues":[{"ref":"A1","title":"In work","description":"d","idState":%d},{"ref":"A2","title":"Closed","description":"d","idState":%d}]}`,
		p.middle, p.final), p.token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var accepted model.ProjectBuilderAcceptRes
	require.NoError(t, json.NewDecoder(res.Body).Decode(&accepted))
	require.Len(t, accepted.Issues, 2)

	p.idIssue = accepted.Issues[0].IdIssue
	startedAt, closedAt := p.times()
	requireNow(t, startedAt, "started_at")
	require.Nil(t, closedAt)

	p.idIssue = accepted.Issues[1].IdIssue
	startedAt, closedAt = p.times()
	require.Nil(t, startedAt)
	requireNow(t, closedAt, "closed_at")
}

func TestIssueStateTimes_DeletedState(t *testing.T) {
	p := newStateTimesProject(t, "state-times-deleted")

	p.createIssue(&p.middle)
	p.setTimes(&oldStartedAt, nil)
	p.deleteState(p.middle, itoa(p.final))
	startedAt, closedAt := p.times()
	requireTime(t, timeOld, oldStartedAt, startedAt, "started_at")
	requireNow(t, closedAt, "moving the issues to a final state closes them")

	p.setTimes(&oldStartedAt, &oldClosedAt)
	p.deleteState(p.final, "null")
	startedAt, closedAt = p.times()
	requireTime(t, timeOld, oldStartedAt, startedAt, "started_at")
	require.Nil(t, closedAt, "an issue without a state is open")
}

func TestIssueStateTimes_StateRemovedByForeignKey(t *testing.T) {
	p := newStateTimesProject(t, "state-times-fk")
	seed := func(idState int64) int64 {
		p.createIssue(&idState)
		p.setTimes(&oldStartedAt, &oldClosedAt)
		return p.idIssuePublic
	}
	idReopened, idReopenedInternal := seed(p.final), p.idIssue
	idClosed, idClosedInternal := seed(p.final), p.idIssue
	_, err := p.app.Pool.Exec(context.Background(), `DELETE FROM issues.state WHERE id_state = $1`, p.final)
	require.NoError(t, err)
	_, closedAt := p.times()
	requireTime(t, timeOld, oldClosedAt, closedAt, "the foreign key does not touch the times")

	p.idIssuePublic, p.idIssue = idReopened, idReopenedInternal
	p.moveTo(&p.middle)
	_, closedAt = p.times()
	require.Nil(t, closedAt)

	p.idIssuePublic, p.idIssue = idClosed, idClosedInternal
	p.moveTo(&p.final2)
	_, closedAt = p.times()
	requireNow(t, closedAt, "closed_at")
}

func TestIssueStateTimes_EditOfProtectedStateKeepsThem(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	for _, tc := range []struct {
		name         string
		pick         func(model.State) bool
		start, final bool
	}{
		{"final keeps its flags", func(s model.State) bool { return s.Final }, false, true},
		{"final becomes open", func(s model.State) bool { return s.Final }, false, false},
		{"start keeps its flags", func(s model.State) bool { return s.Start }, true, false},
		{"start becomes middle", func(s model.State) bool { return s.Start }, false, false},
		{"start becomes final", func(s model.State) bool { return s.Start }, false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := &stateTimesProject{t: t, app: app, token: token, idProject: createProject(t, app, token, "state-times-protected")}
			var target model.State
			for _, state := range loadProjectStates(t, app, token, p.idProject) {
				if tc.pick(state) {
					target = state
				}
			}
			require.True(t, target.Protected)
			p.createIssue(&target.IdState)
			wantClose := timeNone
			if target.Final {
				wantClose = timeOld
				p.setTimes(nil, &oldClosedAt)
			}

			p.editFlags(target.IdState, tc.start, tc.final)

			startedAt, closedAt := p.times()
			require.Nil(t, startedAt)
			requireTime(t, wantClose, oldClosedAt, closedAt, "closed_at")
		})
	}
}

func TestIssueStateTimes_FinalFlag(t *testing.T) {
	p := newStateTimesProject(t, "state-times-flag")
	p.createIssue(&p.final)
	p.setTimes(&oldStartedAt, &oldClosedAt)

	p.editFlags(p.final, false, false)
	_, closedAt := p.times()
	requireTime(t, timeOld, oldClosedAt, closedAt, "clearing the flag keeps the time")
	p.editFlags(p.final, false, true)
	_, closedAt = p.times()
	requireTime(t, timeOld, oldClosedAt, closedAt, "restoring the flag keeps the time")

	p.editFlags(p.final, false, false)
	p.moveTo(&p.middle)
	_, closedAt = p.times()
	require.Nil(t, closedAt, "a move between open states clears a stale time")
	p.editFlags(p.middle, false, true)
	_, closedAt = p.times()
	require.Nil(t, closedAt, "flagging the state final does not invent a time")
}

func TestIssueStateTimes_StateSetByAgent(t *testing.T) {
	p := newStateTimesProject(t, "state-times-agent")
	p.createIssue(&p.start)
	ctx := context.Background()
	for _, mapping := range []struct {
		event   string
		idState int64
	}{{"queued", p.middle}, {"in_progress", p.final}} {
		_, err := p.app.Pool.Exec(ctx,
			`INSERT INTO projects.workflow_event_state_map (id_project, event, id_state) VALUES ($1, $2, $3)`,
			p.idProject, mapping.event, mapping.idState)
		require.NoError(t, err)
	}
	var idUser int64
	require.NoError(t, p.app.Pool.QueryRow(ctx, `SELECT create_by FROM issues.issue WHERE id_issue = $1`, p.idIssue).Scan(&idUser))

	run, err := injector.GetAgentRunRepository().
		InsertForIssue(ctx, p.idIssue, idUser, p.idProject, json.RawMessage(`{"stages":[]}`))
	require.NoError(t, err)
	t.Cleanup(func() { _, _ = p.app.Pool.Exec(ctx, `DELETE FROM agent.run WHERE id_run = $1`, run.IdRun) })
	startedAt, closedAt := p.times()
	requireNow(t, startedAt, "started_at")
	require.Nil(t, closedAt)

	_, err = injector.GetAgentRunRepository().TransitionPhase(ctx, run.IdRun, "queued", "in_progress", "system", nil, "test")
	require.NoError(t, err)
	_, closedAt = p.times()
	requireNow(t, closedAt, "closed_at")
}
