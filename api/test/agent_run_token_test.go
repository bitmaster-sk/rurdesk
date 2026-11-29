package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

// The run token of an issue or release notes run: the agent reaches with it what it reaches with
// its own key, as long as the attempt it was made for runs.

func (fx *runGitRepoFixture) status(t *testing.T, method, url, body, token string) int {
	t.Helper()
	res := Request(t, fx.app, method, url, body, token)
	readBody(t, res)
	return res.StatusCode
}

func (fx *runGitRepoFixture) bindRunToken(t *testing.T, idRun int64) string {
	t.Helper()
	raw, hash, err := agent.MintRunToken()
	require.NoError(t, err)
	require.NoError(t, injector.GetAgentRunRepository().SetRunToken(context.Background(), idRun, hash, time.Now().Add(time.Hour)))
	return raw
}

func issuesUrl(idProject int64) string {
	return fmt.Sprintf("/api/private/project/%d/issue", idProject)
}

func completeUrl(idTask int64) string {
	return fmt.Sprintf("/api/private/agent/task/%d/complete", idTask)
}

func TestIssueRunToken_HasTheAgentsAccess(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, _ := fx.activeRun(t, "run-token-access")
	idOtherProject := fx.project(t, "run-token-access-other")
	idForeignProject := createProject(t, fx.app, fx.token, "run-token-access-foreign")
	token := fx.bindRunToken(t, run.IdRun)

	const newIssue = `{"title":"by the agent","description":"x","estimated":0}`
	for _, idProject := range []int64{run.IdProject, idOtherProject} {
		require.Equal(t, http.StatusOK, fx.status(t, "GET", issuesUrl(idProject), "", token))
		require.Equal(t, http.StatusOK, fx.status(t, "POST", issuesUrl(idProject), newIssue, token))
	}
	require.Equal(t, http.StatusForbidden, fx.status(t, "GET", issuesUrl(idForeignProject), "", token))
	require.Equal(t, http.StatusOK, fx.status(t, "GET", "/api/private/my-issues", "", token))

	visible := func(token string) []int64 {
		res := Request(t, fx.app, "GET", "/api/private/project", "", token)
		require.Equal(t, http.StatusOK, res.StatusCode)
		var projects []model.Project
		require.NoError(t, json.NewDecoder(res.Body).Decode(&projects))
		ids := make([]int64, 0, len(projects))
		for _, project := range projects {
			ids = append(ids, project.IdProject)
		}
		return ids
	}
	require.ElementsMatch(t, visible(fx.agentKey), visible(token), "the token sees the projects the agent key sees")
}

func TestIssueRunToken_DeadWhenRunIsTerminal(t *testing.T) {
	for _, phase := range []string{constants.PhaseDone, constants.PhaseFailed, constants.PhaseCancelled} {
		t.Run(phase, func(t *testing.T) {
			fx := newRunGitRepoFixture(t)
			run, _ := fx.activeRun(t, "run-token-terminal-"+phase)
			token := fx.bindRunToken(t, run.IdRun)
			require.Equal(t, http.StatusOK, fx.status(t, "GET", issuesUrl(run.IdProject), "", token))

			_, err := fx.app.Pool.Exec(context.Background(), "UPDATE agent.run SET phase = $2 WHERE id_run = $1", run.IdRun, phase)
			require.NoError(t, err)

			require.Equal(t, http.StatusUnauthorized, fx.status(t, "GET", issuesUrl(run.IdProject), "", token))
		})
	}
}

func TestIssueRunToken_DeadAfterTheTaskEnds(t *testing.T) {
	for _, status := range []string{constants.TaskStatusCompleted, constants.TaskStatusFailed, constants.TaskStatusCancelled} {
		t.Run(status, func(t *testing.T) {
			fx := newRunGitRepoFixture(t)
			run, task := fx.activeRun(t, "run-token-ended-"+status)
			token := fx.bindRunToken(t, run.IdRun)
			require.Equal(t, http.StatusOK, fx.status(t, "GET", issuesUrl(run.IdProject), "", token))

			_, err := fx.app.Pool.Exec(context.Background(), "UPDATE agent.task SET status = $2 WHERE id_task = $1", task.IdTask, status)
			require.NoError(t, err)

			require.Equal(t, http.StatusUnauthorized, fx.status(t, "GET", issuesUrl(run.IdProject), "", token))
		})
	}
}

func TestIssueRunToken_CompletesOnlyItsOwnRun(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, _ := fx.activeRun(t, "run-token-own")
	_, otherTask := fx.activeRun(t, "run-token-own-other")
	token := fx.bindRunToken(t, run.IdRun)

	require.Equal(t, http.StatusForbidden, fx.status(t, "POST", completeUrl(otherTask.IdTask),
		`{"outcome":"errored","errorReason":"x"}`, token))
	require.Equal(t, constants.TaskStatusActive, fx.reloadTask(t, otherTask.IdTask).Status)
}

// A chat run without its conversation has no scope; that must never read as unrestricted.
func TestChatRunToken_WithoutConversationIsRefused(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	ctx := context.Background()
	idProject := fx.project(t, "run-token-orphan-chat")
	var idRun int64
	require.NoError(t, fx.app.Pool.QueryRow(ctx, `
		INSERT INTO agent.run (id_user_agent, id_project, kind, phase, stage_plan)
		VALUES ($1, $2, 'chat', 'in_progress', '[]')
		RETURNING id_run`, fx.idAgent, idProject).Scan(&idRun))
	task, err := injector.GetAgentTaskRepository().Insert(ctx, idRun, fx.idAgent, constants.StageChat, 1)
	require.NoError(t, err)
	_, err = injector.GetAgentTaskRepository().TransitionStatus(ctx, task.IdTask, constants.TaskStatusPending, constants.TaskStatusActive)
	require.NoError(t, err)

	require.Equal(t, http.StatusUnauthorized, fx.status(t, "GET", issuesUrl(idProject), "", fx.bindRunToken(t, idRun)))
}

// startedStage is a stage attempt as the gateway receives it.
type startedStage struct {
	IdTask   int64  `json:"idTask"`
	Stage    string `json:"stage"`
	RunToken string `json:"runToken"`
}

// queuedRun is an issue run the scheduler may dispatch.
func (fx *runGitRepoFixture) queuedRun(t *testing.T, name string) *model.AgentRun {
	t.Helper()
	idProject := fx.project(t, name)
	fx.integration(t, idProject, "null")
	run := fx.run(t, idProject)
	_, err := fx.app.Pool.Exec(context.Background(),
		`UPDATE issues.issue SET assigned_to = $1 WHERE id_issue = $2`, fx.idAgent, run.IdIssue)
	require.NoError(t, err)
	return run
}

// nextStage lets the scheduler start the run's next attempt.
func (fx *runGitRepoFixture) nextStage(t *testing.T, idRun int64) startedStage {
	t.Helper()
	scheduler := agent.NewScheduler(fx.app.Pool, injector.GetAgentRunRepository(), injector.GetAgentTaskRepository(),
		injector.GetProjectRepository(), injector.GetIssueRepository(),
		&singleRunDispatcher{idRun: idRun, real: injector.GetDispatcher()}, injector.GetRunKinds(), injector.GetNotifier())
	require.NoError(t, scheduler.TickOnce(context.Background()))
	return receivedStage(t, fx.received, idRun)
}

func receivedStage(t *testing.T, received <-chan []byte, idRun int64) startedStage {
	t.Helper()
	for {
		select {
		case raw := <-received:
			var event struct {
				Event   string          `json:"event"`
				IdRun   int64           `json:"idRun"`
				Payload json.RawMessage `json:"payload"`
			}
			require.NoError(t, json.Unmarshal(raw, &event))
			if event.Event != "stage_execute" || event.IdRun != idRun {
				continue
			}
			var stage startedStage
			require.NoError(t, json.Unmarshal(event.Payload, &stage))
			return stage
		case <-time.After(10 * time.Second):
			t.Fatal("the gateway never received the stage")
		}
	}
}

// brainstorming starts the run and returns its first attempt with an agent.
func (fx *runGitRepoFixture) brainstorming(t *testing.T, name string) (*model.AgentRun, startedStage) {
	t.Helper()
	run := fx.queuedRun(t, name)
	pickup := fx.nextStage(t, run.IdRun)
	require.Equal(t, constants.StagePickup, pickup.Stage)
	require.Equal(t, http.StatusOK, fx.status(t, "POST", completeUrl(pickup.IdTask), `{"outcome":"no_action_needed"}`, fx.agentKey))
	stage := fx.nextStage(t, run.IdRun)
	require.Equal(t, constants.StageBrainstorming, stage.Stage)
	return run, stage
}

func TestIssueStage_PayloadCarriesAWorkingRunToken(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, stage := fx.brainstorming(t, "run-token-payload")

	require.Contains(t, stage.RunToken, extctx.RunTokenPrefix)
	require.Equal(t, http.StatusOK, fx.status(t, "GET", issuesUrl(run.IdProject), "", stage.RunToken))

	var expiresAt time.Time
	require.NoError(t, fx.app.Pool.QueryRow(context.Background(),
		"SELECT run_token_expires_at FROM agent.run WHERE id_run = $1", run.IdRun).Scan(&expiresAt))
	require.WithinDuration(t, time.Now().Add(24*time.Hour), expiresAt, time.Minute)
}

func TestReleaseNotesStage_PayloadCarriesAWorkingRunToken(t *testing.T) {
	fx := newReleaseFixture(t, "run-token-release")
	fx.withGateway(t)
	tag := createTag(t, fx.app, fx.adminToken, fx.idProject, "run-token-release")
	release := fx.createDraft(t, tag.IdTag, "run-token-release")
	fx.withAgent(t, release.IdRelease)
	run := fx.notesRun(t, release.IdRelease)
	scheduler := agent.NewScheduler(fx.app.Pool, injector.GetAgentRunRepository(), injector.GetAgentTaskRepository(),
		injector.GetProjectRepository(), injector.GetIssueRepository(),
		&singleRunDispatcher{idRun: run.IdRun, real: injector.GetDispatcher()}, injector.GetRunKinds(), injector.GetNotifier())
	require.NoError(t, scheduler.TickOnce(context.Background()))
	pickup := receivedStage(t, fx.received, run.IdRun)
	fx.completeStage(t, pickup.IdTask, model.CompleteStageReq{Outcome: constants.StageOutcomeNoActionNeeded})
	require.NoError(t, scheduler.TickOnce(context.Background()))
	stage := receivedStage(t, fx.received, run.IdRun)

	require.Equal(t, constants.StageReleaseNotes, stage.Stage)
	require.Contains(t, stage.RunToken, extctx.RunTokenPrefix)
	res := Request(t, fx.app, "GET", issuesUrl(fx.idProject), "", stage.RunToken)
	require.Equal(t, http.StatusOK, res.StatusCode, readBody(t, res))
}

// A person answers days after the attempt ended: the next attempt brings its own token.
func TestRunToken_NewAttemptReplacesTheOldOne(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, first := fx.brainstorming(t, "run-token-days-later")
	require.Equal(t, http.StatusOK, fx.status(t, "POST", completeUrl(first.IdTask),
		`{"outcome":"question_asked","message":"Which one?","messageKind":"brainstorming_question"}`, first.RunToken))
	require.Equal(t, constants.PhaseAwaitingInput, fx.reloadRun(t, run.IdRun).Phase)
	_, err := fx.app.Pool.Exec(context.Background(),
		"UPDATE agent.run SET run_token_expires_at = now() - interval '5 days' WHERE id_run = $1", run.IdRun)
	require.NoError(t, err)

	require.Equal(t, http.StatusOK, fx.status(t, "POST", "/api/private/message",
		fmt.Sprintf(`{"message":"The second one.","idRecipient":%d,"idMessageRecipientType":4}`, *run.IdIssue), fx.token))
	require.Equal(t, http.StatusOK, fx.status(t, "POST", fmt.Sprintf("/api/private/agent/run/%d/feedback", run.IdRun), "", fx.token))
	second := fx.nextStage(t, run.IdRun)

	require.Equal(t, constants.StageBrainstorming, second.Stage)
	require.NotEqual(t, first.RunToken, second.RunToken)
	require.Equal(t, http.StatusOK, fx.status(t, "GET", issuesUrl(run.IdProject), "", second.RunToken))
	require.Equal(t, http.StatusUnauthorized, fx.status(t, "GET", issuesUrl(run.IdProject), "", first.RunToken))
}

func TestRunToken_ContinueAfterFailureBringsANewToken(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, first := fx.brainstorming(t, "run-token-continue")
	require.Equal(t, http.StatusOK, fx.status(t, "POST", completeUrl(first.IdTask), `{"outcome":"errored","errorReason":"x"}`, first.RunToken))
	require.Equal(t, http.StatusOK, fx.status(t, "POST", fmt.Sprintf("/api/private/agent/run/%d/continue", run.IdRun), "", fx.token))

	second := fx.nextStage(t, run.IdRun)

	require.Equal(t, http.StatusOK, fx.status(t, "GET", issuesUrl(run.IdProject), "", second.RunToken))
	require.Equal(t, http.StatusUnauthorized, fx.status(t, "GET", issuesUrl(run.IdProject), "", first.RunToken))
}

func TestRunToken_DiesWithTheAttempt(t *testing.T) {
	endings := map[string]func(t *testing.T, fx *runGitRepoFixture, run *model.AgentRun, stage startedStage){
		"completed": func(t *testing.T, fx *runGitRepoFixture, _ *model.AgentRun, stage startedStage) {
			require.Equal(t, http.StatusOK, fx.status(t, "POST", completeUrl(stage.IdTask),
				`{"outcome":"no_action_needed","message":"Clear.","messageKind":"brainstorming_complete"}`, stage.RunToken))
		},
		"errored": func(t *testing.T, fx *runGitRepoFixture, _ *model.AgentRun, stage startedStage) {
			require.Equal(t, http.StatusOK, fx.status(t, "POST", completeUrl(stage.IdTask), `{"outcome":"errored","errorReason":"x"}`, stage.RunToken))
		},
		"gateway restart": func(t *testing.T, fx *runGitRepoFixture, _ *model.AgentRun, _ startedStage) {
			require.Equal(t, http.StatusOK, fx.status(t, "POST", "/api/private/agent/gateway/recovered", `{}`, fx.agentKey))
		},
		"stale heartbeat": func(t *testing.T, fx *runGitRepoFixture, _ *model.AgentRun, stage startedStage) {
			_, err := fx.app.Pool.Exec(context.Background(),
				`UPDATE agent.task SET last_heartbeat_at = now() - interval '11 minutes' WHERE id_task = $1`, stage.IdTask)
			require.NoError(t, err)
			injector.GetSweep().HeartbeatSweepOnce(context.Background())
		},
		"cancel": func(t *testing.T, fx *runGitRepoFixture, run *model.AgentRun, _ startedStage) {
			require.Equal(t, http.StatusOK, fx.status(t, "POST", fmt.Sprintf("/api/private/agent/run/%d/cancel", run.IdRun), "{}", fx.token))
		},
		"restart": func(t *testing.T, fx *runGitRepoFixture, run *model.AgentRun, _ startedStage) {
			require.Equal(t, http.StatusOK, fx.status(t, "POST", fmt.Sprintf("/api/private/agent/run/%d/restart", run.IdRun), "", fx.token))
		},
	}
	for name, end := range endings {
		t.Run(name, func(t *testing.T) {
			fx := newRunGitRepoFixture(t)
			run, stage := fx.brainstorming(t, "run-token-dies-"+name)
			require.Equal(t, http.StatusOK, fx.status(t, "GET", issuesUrl(run.IdProject), "", stage.RunToken))

			end(t, fx, run, stage)

			require.Equal(t, http.StatusUnauthorized, fx.status(t, "GET", issuesUrl(run.IdProject), "", stage.RunToken))
			require.Equal(t, http.StatusOK, fx.status(t, "GET", issuesUrl(run.IdProject), "", fx.agentKey), "the gateway's key is not affected")
		})
	}
}

// A weak model submits twice, and its gateway then reports the failure it saw: the first result stays.
func TestRunToken_SecondCompleteKeepsTheFirstResult(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, stage := fx.brainstorming(t, "run-token-twice")
	const submission = `{"outcome":"question_asked","message":"Which one?","messageKind":"brainstorming_question"}`
	require.Equal(t, http.StatusOK, fx.status(t, "POST", completeUrl(stage.IdTask), submission, stage.RunToken))

	require.Equal(t, http.StatusUnauthorized, fx.status(t, "POST", completeUrl(stage.IdTask), submission, stage.RunToken))
	require.Equal(t, http.StatusOK, fx.status(t, "POST", completeUrl(stage.IdTask),
		`{"outcome":"errored","errorReason":"turn_limit_exhausted"}`, fx.agentKey))

	require.Equal(t, constants.TaskStatusCompleted, fx.reloadTask(t, stage.IdTask).Status)
	require.Equal(t, constants.PhaseAwaitingInput, fx.reloadRun(t, run.IdRun).Phase)
}

// The agent only sees the text of the MCP error, so that text must make it stop.
func TestRunToken_McpTellsTheAgentToStopAfterItsAttempt(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, stage := fx.brainstorming(t, "run-token-mcp-ended")
	callContext := func() (text string, isError bool) {
		headers := map[string]string{
			"Content-Type":  "application/json",
			"Accept":        "application/json, text/event-stream",
			"Authorization": "Bearer " + stage.RunToken,
		}
		initialized := RequestWithHeaders(t, fx.app, "POST", "/mcp/plan/http",
			`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}`, headers)
		require.Equal(t, http.StatusOK, initialized.StatusCode)
		headers["Mcp-Session-Id"] = initialized.Header.Get("Mcp-Session-Id")
		called := RequestWithHeaders(t, fx.app, "POST", "/mcp/plan/http",
			fmt.Sprintf(`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_project_context","arguments":{"project_id":%d}}}`, run.IdProject), headers)
		require.Equal(t, http.StatusOK, called.StatusCode)
		var answer struct {
			Result struct {
				IsError bool `json:"isError"`
				Content []struct {
					Text string `json:"text"`
				} `json:"content"`
			} `json:"result"`
		}
		require.NoError(t, json.Unmarshal([]byte(readBody(t, called)), &answer))
		require.NotEmpty(t, answer.Result.Content)
		return answer.Result.Content[0].Text, answer.Result.IsError
	}

	text, isError := callContext()
	require.False(t, isError, text)

	require.Equal(t, http.StatusOK, fx.status(t, "POST", completeUrl(stage.IdTask),
		`{"outcome":"question_asked","message":"Which one?","messageKind":"brainstorming_question"}`, stage.RunToken))

	text, isError = callContext()
	require.True(t, isError)
	require.Contains(t, text, "stop now")
}

func TestRunToken_RetriesARejectedComplete(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	_, stage := fx.brainstorming(t, "run-token-rejected")

	require.Equal(t, http.StatusBadRequest, fx.status(t, "POST", completeUrl(stage.IdTask), `{"outcome":"nonsense"}`, stage.RunToken))
	require.Equal(t, http.StatusOK, fx.status(t, "POST", completeUrl(stage.IdTask), `{"outcome":"no_action_needed"}`, stage.RunToken))
}

func TestRunToken_CannotCreateAnApiKey(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	_, stage := fx.brainstorming(t, "run-token-api-key")

	const body = `{"name":"permanent"}`
	require.Equal(t, http.StatusForbidden, fx.status(t, "POST", "/api/private/user/api-key", body, fx.agentKey))
	require.Equal(t, http.StatusForbidden, fx.status(t, "POST", "/api/private/user/api-key", body, stage.RunToken))
}

// An API key never carries admin rights, so neither does the token that replaces it.
func TestRunToken_NeverCarriesAdminRights(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, _ := fx.activeRun(t, "run-token-admin")
	_, err := fx.app.Pool.Exec(context.Background(), "UPDATE users.user SET is_admin = TRUE WHERE id_user = $1", fx.idAgent)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, err := fx.app.Pool.Exec(context.Background(), "UPDATE users.user SET is_admin = FALSE WHERE id_user = $1", fx.idAgent)
		require.NoError(t, err)
	})

	require.Equal(t, http.StatusForbidden, fx.status(t, "GET", "/api/private/admin/user", "", fx.agentKey))
	require.Equal(t, http.StatusForbidden, fx.status(t, "GET", "/api/private/admin/user", "", fx.bindRunToken(t, run.IdRun)))
}

// Revoking or regenerating the agent's key cuts off its running agent at once.
func TestRunToken_DiesWithTheAgentKey(t *testing.T) {
	requests := map[string]func(idAgent int64) (method, url string){
		"revoked": func(idAgent int64) (string, string) {
			return "DELETE", fmt.Sprintf("/api/private/admin/user/%d/api-key", idAgent)
		},
		"regenerated": func(idAgent int64) (string, string) {
			return "POST", fmt.Sprintf("/api/private/admin/user/%d/api-key/token", idAgent)
		},
	}
	for name, request := range requests {
		t.Run(name, func(t *testing.T) {
			fx := newRunGitRepoFixture(t)
			run, _ := fx.activeRun(t, "run-token-key-"+name)
			token := fx.bindRunToken(t, run.IdRun)
			require.Equal(t, http.StatusOK, fx.status(t, "GET", issuesUrl(run.IdProject), "", token))

			method, url := request(fx.idAgent)
			require.Less(t, fx.status(t, method, url, "", fx.token), http.StatusBadRequest)

			require.Equal(t, http.StatusUnauthorized, fx.status(t, "GET", issuesUrl(run.IdProject), "", token))
		})
	}
}

// The token authenticates as the run's agent, so it must not survive a hand-off to another one.
func TestRunToken_DiesWhenTheRunIsReassigned(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, _ := fx.activeRun(t, "run-token-reassign")
	token := fx.bindRunToken(t, run.IdRun)
	res := Request(t, fx.app, "POST", "/api/private/admin/user", `{"name":"run token successor","isAgent":true}`, fx.token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var successor model.AdminCreateUserRes
	require.NoError(t, json.NewDecoder(res.Body).Decode(&successor))
	require.Equal(t, http.StatusOK, fx.status(t, "POST", fmt.Sprintf("/api/private/project/%d/member/user", run.IdProject),
		fmt.Sprintf(`{"idUser":%d,"role":"member"}`, successor.IdUser), fx.token))

	reassigned, err := injector.GetAgentRunRepository().ReassignAgent(context.Background(), run.IdRun, successor.IdUser)
	require.NoError(t, err)
	require.NotNil(t, reassigned)

	require.Equal(t, http.StatusUnauthorized, fx.status(t, "GET", issuesUrl(run.IdProject), "", token))
}

// A cancel that could not update the task leaves it active; leaving the terminal phase again must
// not revive the token.
func TestRunToken_StaysDeadAfterCancelAndContinue(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	ctx := context.Background()
	run, _ := fx.activeRun(t, "run-token-revive")
	token := fx.bindRunToken(t, run.IdRun)
	runs := injector.GetAgentRunRepository()
	_, err := runs.TransitionPhase(ctx, run.IdRun, constants.PhaseInProgress, constants.PhaseCancelled, constants.ActorTypeSystem, nil, "test")
	require.NoError(t, err)

	_, err = runs.TransitionPhase(ctx, run.IdRun, constants.PhaseCancelled, constants.PhaseQueued, constants.ActorTypeSystem, nil, "test")
	require.NoError(t, err)

	require.Equal(t, http.StatusUnauthorized, fx.status(t, "GET", issuesUrl(run.IdProject), "", token))
}

func TestRunToken_DeadAfterItsLifetime(t *testing.T) {
	fx := newRunGitRepoFixture(t)
	run, stage := fx.brainstorming(t, "run-token-lifetime")
	_, err := fx.app.Pool.Exec(context.Background(), "UPDATE agent.run SET run_token_expires_at = now() WHERE id_run = $1", run.IdRun)
	require.NoError(t, err)

	require.Equal(t, constants.TaskStatusActive, fx.reloadTask(t, stage.IdTask).Status)
	require.Equal(t, http.StatusUnauthorized, fx.status(t, "GET", issuesUrl(run.IdProject), "", stage.RunToken))
}
