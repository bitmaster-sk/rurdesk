package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

// Only a person controls a run: every control request is refused to the agent, whichever of its
// tokens it uses, on a run where the same request of a member succeeds.

const runControlMemberEmail = "runcontrol@test.sk"

type runControlRequest struct {
	name       string
	method     string
	path       string
	body       string
	phase      string
	isAssigned bool
	prepare    func(t *testing.T, fx *runGitRepoFixture, run *model.AgentRun)
}

var runControlRequests = []runControlRequest{
	{name: "approve", method: "POST", path: "/approve", body: `{}`, phase: constants.PhaseAwaitingApproval, isAssigned: true},
	{name: "cancel", method: "POST", path: "/cancel", body: `{}`, phase: constants.PhaseQueued, isAssigned: true},
	{name: "continue", method: "POST", path: "/continue", phase: constants.PhaseFailed, isAssigned: true},
	{name: "feedback", method: "POST", path: "/feedback", phase: constants.PhaseAwaitingApproval, isAssigned: true, prepare: addNewFeedback},
	{name: "restart", method: "POST", path: "/restart", phase: constants.PhaseQueued, isAssigned: true},
	{name: "stage plan", method: "PATCH", path: "/stage-plan", body: `{"stage":"design","idsSkill":[],"maxTurns":7}`,
		phase: constants.PhaseQueued, isAssigned: true},
	{name: "workflow", method: "PATCH", path: "/workflow", body: `{"isShortWorkflow":true}`, phase: constants.PhaseQueued, isAssigned: true},
	{name: "assign agent", method: "POST", phase: constants.PhaseQueued},
}

// addNewFeedback completes a design and comments on it, so there is feedback to send.
func addNewFeedback(t *testing.T, fx *runGitRepoFixture, run *model.AgentRun) {
	t.Helper()
	task, err := injector.GetAgentTaskRepository().Insert(context.Background(), run.IdRun, fx.idAgent, constants.StageDesign, 1)
	require.NoError(t, err)
	_, err = fx.app.Pool.Exec(context.Background(), `UPDATE agent.task SET status = $1 WHERE id_task = $2`,
		constants.TaskStatusCompleted, task.IdTask)
	require.NoError(t, err)
	comment := fmt.Sprintf(`{"idRecipient":%d,"idMessageRecipientType":4,"message":"change it"}`, *run.IdIssue)
	require.Equal(t, http.StatusOK, fx.status(t, "POST", "/api/private/message", comment, fx.token))
}

func (fx *runGitRepoFixture) idIssuePublic(t *testing.T, run *model.AgentRun) int64 {
	t.Helper()
	var idIssuePublic int64
	require.NoError(t, fx.app.Pool.QueryRow(context.Background(),
		`SELECT id_issue_public FROM issues.issue WHERE id_issue = $1`, *run.IdIssue).Scan(&idIssuePublic))
	return idIssuePublic
}

// controlledRun returns a run the request succeeds on and the token of a member of its project.
func (fx *runGitRepoFixture) controlledRun(t *testing.T, request runControlRequest) (*model.AgentRun, string) {
	t.Helper()
	idProject := fx.project(t, "run-control")
	fx.integration(t, idProject, "null")
	run := fx.run(t, idProject)
	memberToken := registerMemberInProject(t, fx.app, fx.token, idProject, runControlMemberEmail)

	ctx := context.Background()
	if request.isAssigned {
		_, err := fx.app.Pool.Exec(ctx, `UPDATE issues.issue SET assigned_to = $1 WHERE id_issue = $2`, fx.idAgent, run.IdIssue)
		require.NoError(t, err)
	}
	_, err := fx.app.Pool.Exec(ctx, `UPDATE agent.run SET phase = $1 WHERE id_run = $2`, request.phase, run.IdRun)
	require.NoError(t, err)
	if request.prepare != nil {
		request.prepare(t, fx, run)
	}
	return run, memberToken
}

func (fx *runGitRepoFixture) control(t *testing.T, request runControlRequest, run *model.AgentRun, token string) *http.Response {
	t.Helper()
	if request.path == "" {
		return Request(t, fx.app, request.method,
			fmt.Sprintf("%s/%d/assign-agent", issuesUrl(run.IdProject), fx.idIssuePublic(t, run)),
			fmt.Sprintf(`{"idUserAgent":%d,"isShortWorkflow":true}`, fx.idAgent), token)
	}
	return Request(t, fx.app, request.method, fmt.Sprintf("/api/private/agent/run/%d%s", run.IdRun, request.path), request.body, token)
}

type runControlState struct {
	phase      string
	stagePlan  string
	idAssignee *int64
	runCount   int
	taskCount  int
	eventCount int
}

func (fx *runGitRepoFixture) controlState(t *testing.T, run *model.AgentRun) runControlState {
	t.Helper()
	var state runControlState
	require.NoError(t, fx.app.Pool.QueryRow(context.Background(), `
		SELECT r.phase, r.stage_plan::text, i.assigned_to,
			(SELECT count(*) FROM agent.run WHERE id_issue = i.id_issue),
			(SELECT count(*) FROM agent.task WHERE id_run = r.id_run),
			(SELECT count(*) FROM agent.run_event WHERE id_run = r.id_run)
		FROM agent.run r JOIN issues.issue i ON i.id_issue = r.id_issue
		WHERE r.id_run = $1`, run.IdRun,
	).Scan(&state.phase, &state.stagePlan, &state.idAssignee, &state.runCount, &state.taskCount, &state.eventCount))
	return state
}

func TestRunControl_IsRefusedToTheAgent(t *testing.T) {
	agentTokens := map[string]func(t *testing.T, fx *runGitRepoFixture) string{
		"API key": func(_ *testing.T, fx *runGitRepoFixture) string { return fx.agentKey },
		"run token of another run": func(t *testing.T, fx *runGitRepoFixture) string {
			other, _ := fx.activeRun(t, "run-control-other")
			return fx.bindRunToken(t, other.IdRun)
		},
	}
	for _, request := range runControlRequests {
		for tokenName, agentToken := range agentTokens {
			t.Run(request.name+" with "+tokenName, func(t *testing.T) {
				fx := newRunGitRepoFixture(t)
				run, _ := fx.controlledRun(t, request)
				token := agentToken(t, fx)
				before := fx.controlState(t, run)

				res := fx.control(t, request, run, token)

				body := readBody(t, res)
				require.Equal(t, http.StatusForbidden, res.StatusCode, body)
				require.Contains(t, body, `"code":"FORBIDDEN"`)
				require.Equal(t, before, fx.controlState(t, run))
			})
		}
	}
}

func TestRunControl_IsOpenToAMember(t *testing.T) {
	for _, request := range runControlRequests {
		t.Run(request.name, func(t *testing.T) {
			fx := newRunGitRepoFixture(t)
			run, memberToken := fx.controlledRun(t, request)
			before := fx.controlState(t, run)

			res := fx.control(t, request, run, memberToken)

			require.Equal(t, http.StatusOK, res.StatusCode, readBody(t, res))
			require.NotEqual(t, before, fx.controlState(t, run))
		})
	}
}

func TestRunControl_IsOpenToAMembersPersonalApiKey(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, memberToken := fx.controlledRun(t, runControlRequests[0])
	res := Request(t, fx.app, "POST", userApiKeyURL, `{"name":"run control"}`, memberToken)
	require.Equal(t, http.StatusCreated, res.StatusCode)
	var key model.CreateApiKeyRes
	require.NoError(t, json.NewDecoder(res.Body).Decode(&key))

	res = fx.control(t, runControlRequests[0], run, key.RawKey)

	require.Equal(t, http.StatusOK, res.StatusCode, readBody(t, res))
	require.Equal(t, constants.PhaseInProgress, fx.reloadRun(t, run.IdRun).Phase)
}

func TestAssigningAFailedRun_RecordsWhoContinuedIt(t *testing.T) {
	failedRun := runControlRequest{phase: constants.PhaseFailed}
	for _, tc := range []struct {
		name      string
		isAgent   bool
		actorType string
	}{
		{name: "agent", isAgent: true, actorType: constants.ActorTypeAgent},
		{name: "person", actorType: constants.ActorTypeUser},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fx := newRunGitRepoFixture(t)
			run, token := fx.controlledRun(t, failedRun)
			idCaller := idOfUser(t, fx.app, fx.token, runControlMemberEmail)
			if tc.isAgent {
				token, idCaller = fx.agentKey, fx.idAgent
			}

			require.Equal(t, http.StatusOK, fx.status(t, "PATCH",
				fmt.Sprintf("%s/%d", issuesUrl(run.IdProject), fx.idIssuePublic(t, run)),
				fmt.Sprintf(`{"assignedTo":%d}`, fx.idAgent), token))

			require.Equal(t, constants.PhaseQueued, fx.reloadRun(t, run.IdRun).Phase)
			events, err := injector.GetAgentRunRepository().LoadEvents(context.Background(), run.IdRun)
			require.NoError(t, err)
			require.NotEmpty(t, events)
			last := events[len(events)-1]
			require.Equal(t, tc.actorType, last.ActorType)
			require.NotNil(t, last.IdUser)
			require.Equal(t, idCaller, *last.IdUser)
		})
	}
}
