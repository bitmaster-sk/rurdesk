package test

import (
	"context"
	"encoding/json"
	"fmt"
	"math/rand"
	"net/http"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/suite"
)

type WorkflowEventMapSuite struct {
	suite.Suite
	App           *issue.Application
	OwnerToken    string
	MemberToken   string
	AgentUserID   int64
	IdProject     int64
	IdStateToDo   int64
	IdStateInProg int64
	IdStateDone   int64
	IdGitInt      int64
}

func (s *WorkflowEventMapSuite) SetupSuite() {
	s.App = Setup(s.T())
	s.OwnerToken = Token(s.T(), s.App)

	// Register and log in a member user (via admin; public registration closed post-bootstrap)
	Request(s.T(), s.App, "POST", "/api/private/admin/user",
		`{"name":"psmember","email":"psmember@test.sk","password":"kreslo"}`, Token(s.T(), s.App))
	loginRes := Request(s.T(), s.App, "POST", "/api/public/login",
		`{"email":"psmember@test.sk","password":"kreslo"}`, "")
	s.Require().Equal(http.StatusOK, loginRes.StatusCode)
	var tk struct{ Token string }
	json.NewDecoder(loginRes.Body).Decode(&tk)
	s.MemberToken = tk.Token

	var memberUser model.User
	memberRes := Request(s.T(), s.App, "GET", "/api/private/user", "", s.MemberToken)
	json.NewDecoder(memberRes.Body).Decode(&memberUser)

	prjRes := Request(s.T(), s.App, "POST", "/api/private/project",
		`{"name":"ps-map-test-project","color":"#112233"}`, s.OwnerToken)
	s.Require().Equal(http.StatusOK, prjRes.StatusCode)
	var prj struct {
		IdProject int64 `json:"idProject"`
	}
	json.NewDecoder(prjRes.Body).Decode(&prj)
	s.IdProject = prj.IdProject

	addRes := Request(s.T(), s.App, "POST",
		fmt.Sprintf("/api/private/project/%d/member/user", s.IdProject),
		fmt.Sprintf(`{"idUser":%d,"role":"member"}`, memberUser.IdUser), s.OwnerToken)
	s.Require().Equal(http.StatusOK, addRes.StatusCode)

	// Create an agent user — runs reference it via run.id_user_agent (FK to users.user).
	Request(s.T(), s.App, "POST", "/api/private/admin/user",
		`{"name":"psbot","email":"psbot@test.sk","password":"kreslo"}`, s.OwnerToken)
	agentLogin := Request(s.T(), s.App, "POST", "/api/public/login",
		`{"email":"psbot@test.sk","password":"kreslo"}`, "")
	s.Require().Equal(http.StatusOK, agentLogin.StatusCode)
	var agentTk struct{ Token string }
	json.NewDecoder(agentLogin.Body).Decode(&agentTk)
	var agentUser model.User
	agentRes := Request(s.T(), s.App, "GET", "/api/private/user", "", agentTk.Token)
	json.NewDecoder(agentRes.Body).Decode(&agentUser)
	s.AgentUserID = agentUser.IdUser
	_, err := s.App.Pool.Exec(context.Background(),
		"UPDATE users.user SET is_agent = TRUE WHERE id_user = $1", s.AgentUserID)
	s.Require().NoError(err)

	s.IdStateToDo = s.createState("To Do", false, false)
	s.IdStateInProg = s.createState("In Progress", false, false)
	s.IdStateDone = s.createState("Done", false, true)
}

func (s *WorkflowEventMapSuite) createState(name string, start, final bool) int64 {
	body := fmt.Sprintf(`{"idProject":%d,"name":%q,"start":%v,"final":%v}`,
		s.IdProject, name, start, final)
	res := Request(s.T(), s.App, "POST", "/api/private/state", body, s.OwnerToken)
	s.Require().Equal(http.StatusOK, res.StatusCode)
	var st model.State
	json.NewDecoder(res.Body).Decode(&st)
	return st.IdState
}

// The project holds one integration, so tests share it.
func (s *WorkflowEventMapSuite) gitIntegration() int64 {
	if s.IdGitInt != 0 {
		return s.IdGitInt
	}
	body := fmt.Sprintf(
		`{"name":"mock-git-%d","hostType":"github","baseUrl":%q,"repoPath":"org/repo-%d","accessToken":"ghp_mock_token"}`,
		rand.Int63(), "https://api.github.test", rand.Int63(),
	)
	res := Request(s.T(), s.App, "POST",
		fmt.Sprintf("/api/private/project/%d/git-integration", s.IdProject),
		body, s.OwnerToken)
	s.Require().Equal(http.StatusCreated, res.StatusCode)
	var gitInt model.GitIntegrationRes
	json.NewDecoder(res.Body).Decode(&gitInt)
	s.IdGitInt = gitInt.IdGitIntegration
	return s.IdGitInt
}

func (s *WorkflowEventMapSuite) url() string {
	return fmt.Sprintf("/api/private/project/%d/workflow-event-state-map", s.IdProject)
}

func (s *WorkflowEventMapSuite) mapEventTo(event string, idState int64) {
	body := fmt.Sprintf(`{"mappings":[{"event":%q,"idState":%d}]}`, event, idState)
	res := Request(s.T(), s.App, "PUT", s.url(), body, s.OwnerToken)
	s.Require().Equal(http.StatusOK, res.StatusCode)
}

func (s *WorkflowEventMapSuite) clearEventMap() {
	Request(s.T(), s.App, "PUT", s.url(), `{"mappings":[]}`, s.OwnerToken)
}

func (s *WorkflowEventMapSuite) createIssue(title string) model.Issue {
	body := fmt.Sprintf(
		`{"title":%q,"description":"phase state map test issue body","estimated":0}`, title)
	res := Request(s.T(), s.App, "POST",
		fmt.Sprintf("/api/private/project/%d/issue", s.IdProject), body, s.OwnerToken)
	s.Require().Equal(http.StatusOK, res.StatusCode)
	var iss model.Issue
	json.NewDecoder(res.Body).Decode(&iss)
	return iss
}

func (s *WorkflowEventMapSuite) loadIssueState(idIssue int64) *int64 {
	var idState *int64
	err := s.App.Pool.QueryRow(context.Background(),
		`SELECT id_state FROM issues.issue WHERE id_issue = $1`, idIssue).Scan(&idState)
	s.Require().NoError(err)
	return idState
}

func (s *WorkflowEventMapSuite) Test_GetMappings_Empty() {
	res := Request(s.T(), s.App, "GET", s.url(), "", s.OwnerToken)
	s.Equal(http.StatusOK, res.StatusCode)
	var mappings []model.WorkflowEventMapping
	json.NewDecoder(res.Body).Decode(&mappings)
	s.Empty(mappings)
}

func (s *WorkflowEventMapSuite) Test_ReplaceMappings_CreatesRows() {
	body := fmt.Sprintf(`{"mappings":[{"event":"in_progress","idState":%d},{"event":"done","idState":%d}]}`,
		s.IdStateInProg, s.IdStateDone)
	putRes := Request(s.T(), s.App, "PUT", s.url(), body, s.OwnerToken)
	s.Equal(http.StatusOK, putRes.StatusCode)

	getRes := Request(s.T(), s.App, "GET", s.url(), "", s.OwnerToken)
	s.Equal(http.StatusOK, getRes.StatusCode)
	var mappings []model.WorkflowEventMapping
	json.NewDecoder(getRes.Body).Decode(&mappings)
	s.Len(mappings, 2)
}

func (s *WorkflowEventMapSuite) Test_ReplaceMappings_OverwritesPrevious() {
	body1 := fmt.Sprintf(`{"mappings":[{"event":"in_progress","idState":%d}]}`, s.IdStateInProg)
	Request(s.T(), s.App, "PUT", s.url(), body1, s.OwnerToken)

	body2 := fmt.Sprintf(`{"mappings":[{"event":"done","idState":%d}]}`, s.IdStateDone)
	Request(s.T(), s.App, "PUT", s.url(), body2, s.OwnerToken)

	getRes := Request(s.T(), s.App, "GET", s.url(), "", s.OwnerToken)
	var mappings []model.WorkflowEventMapping
	json.NewDecoder(getRes.Body).Decode(&mappings)
	s.Len(mappings, 1)
	s.Equal("done", mappings[0].Event)
}

func (s *WorkflowEventMapSuite) Test_ReplaceMappings_EmptyArray_ClearsAll() {
	body1 := fmt.Sprintf(`{"mappings":[{"event":"in_progress","idState":%d}]}`, s.IdStateInProg)
	Request(s.T(), s.App, "PUT", s.url(), body1, s.OwnerToken)

	clearRes := Request(s.T(), s.App, "PUT", s.url(), `{"mappings":[]}`, s.OwnerToken)
	s.Equal(http.StatusOK, clearRes.StatusCode)

	getRes := Request(s.T(), s.App, "GET", s.url(), "", s.OwnerToken)
	var mappings []model.WorkflowEventMapping
	json.NewDecoder(getRes.Body).Decode(&mappings)
	s.Empty(mappings)
}

func (s *WorkflowEventMapSuite) Test_ReplaceMappings_InvalidEvent_Returns400() {
	body := fmt.Sprintf(`{"mappings":[{"event":"nonexistent","idState":%d}]}`, s.IdStateInProg)
	res := Request(s.T(), s.App, "PUT", s.url(), body, s.OwnerToken)
	s.Equal(http.StatusBadRequest, res.StatusCode)
}

func (s *WorkflowEventMapSuite) Test_ReplaceMappings_DuplicatePhase_Returns400() {
	body := fmt.Sprintf(`{"mappings":[{"event":"in_progress","idState":%d},{"event":"in_progress","idState":%d}]}`,
		s.IdStateInProg, s.IdStateDone)
	res := Request(s.T(), s.App, "PUT", s.url(), body, s.OwnerToken)
	s.Equal(http.StatusBadRequest, res.StatusCode)
}

func (s *WorkflowEventMapSuite) Test_ReplaceMappings_StateFromOtherProject_Returns400() {
	prjRes := Request(s.T(), s.App, "POST", "/api/private/project",
		`{"name":"ps-map-other-project","color":"#999999"}`, s.OwnerToken)
	s.Require().Equal(http.StatusOK, prjRes.StatusCode)
	var otherPrj struct {
		IdProject int64 `json:"idProject"`
	}
	json.NewDecoder(prjRes.Body).Decode(&otherPrj)

	stateBody := fmt.Sprintf(`{"idProject":%d,"name":"OtherState","start":false,"final":false}`, otherPrj.IdProject)
	stateRes := Request(s.T(), s.App, "POST", "/api/private/state", stateBody, s.OwnerToken)
	s.Require().Equal(http.StatusOK, stateRes.StatusCode)
	var otherState model.State
	json.NewDecoder(stateRes.Body).Decode(&otherState)

	body := fmt.Sprintf(`{"mappings":[{"event":"in_progress","idState":%d}]}`, otherState.IdState)
	res := Request(s.T(), s.App, "PUT", s.url(), body, s.OwnerToken)
	s.Equal(http.StatusBadRequest, res.StatusCode)
}

func (s *WorkflowEventMapSuite) Test_ReplaceMappings_NilIdState_SkipsRow() {
	body := `{"mappings":[{"event":"in_progress","idState":null}]}`
	res := Request(s.T(), s.App, "PUT", s.url(), body, s.OwnerToken)
	s.Equal(http.StatusOK, res.StatusCode)

	getRes := Request(s.T(), s.App, "GET", s.url(), "", s.OwnerToken)
	var mappings []model.WorkflowEventMapping
	json.NewDecoder(getRes.Body).Decode(&mappings)
	s.Empty(mappings)
}

func (s *WorkflowEventMapSuite) Test_ACL_MemberCannot_Replace() {
	body := fmt.Sprintf(`{"mappings":[{"event":"in_progress","idState":%d}]}`, s.IdStateInProg)
	res := Request(s.T(), s.App, "PUT", s.url(), body, s.MemberToken)
	s.Equal(http.StatusForbidden, res.StatusCode)
}

func (s *WorkflowEventMapSuite) Test_ACL_MemberCannot_Get() {
	res := Request(s.T(), s.App, "GET", s.url(), "", s.MemberToken)
	s.Equal(http.StatusForbidden, res.StatusCode)
}

func (s *WorkflowEventMapSuite) Test_Mirror_AppliesOnPhaseTransition() {
	body := fmt.Sprintf(`{"mappings":[{"event":"in_progress","idState":%d}]}`, s.IdStateInProg)
	putRes := Request(s.T(), s.App, "PUT", s.url(), body, s.OwnerToken)
	s.Require().Equal(http.StatusOK, putRes.StatusCode)

	issueRes := Request(s.T(), s.App, "POST",
		fmt.Sprintf("/api/private/project/%d/issue", s.IdProject),
		`{"title":"mirror test issue","description":"phase state map test issue body","estimated":0}`, s.OwnerToken)
	s.Require().Equal(http.StatusOK, issueRes.StatusCode)
	var iss model.Issue
	json.NewDecoder(issueRes.Body).Decode(&iss)

	ctx := context.Background()
	var idRun int64
	err := s.App.Pool.QueryRow(ctx, `
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		VALUES ($1, $2, $3, 'queued', '{"stages":[]}')
		RETURNING id_run
	`, iss.IdIssue, s.AgentUserID, s.IdProject).Scan(&idRun)
	s.Require().NoError(err)

	// Goes through the injected repository so the mirror is wired in, unlike a bare TransitionPhase call.
	agentRunRepo := injector.GetAgentRunRepository()
	_, err = agentRunRepo.TransitionPhase(ctx, idRun, "queued", "in_progress", "system", nil, "test")
	s.Require().NoError(err)

	var idState *int64
	err = s.App.Pool.QueryRow(ctx,
		`SELECT id_state FROM issues.issue WHERE id_issue = $1`, iss.IdIssue).Scan(&idState)
	s.Require().NoError(err)
	s.Require().NotNil(idState)
	s.Equal(s.IdStateInProg, *idState)

	s.App.Pool.Exec(ctx, `DELETE FROM agent.run WHERE id_run = $1`, idRun) //nolint:errcheck
	Request(s.T(), s.App, "PUT", s.url(), `{"mappings":[]}`, s.OwnerToken)
}

func (s *WorkflowEventMapSuite) Test_Mirror_AppliesOnSetPrInfoFrom() {
	inQaStateID := s.createState("In QA", false, false)
	body := fmt.Sprintf(`{"mappings":[{"event":"pr_open","idState":%d}]}`, inQaStateID)
	putRes := Request(s.T(), s.App, "PUT", s.url(), body, s.OwnerToken)
	s.Require().Equal(http.StatusOK, putRes.StatusCode)

	issueRes := Request(s.T(), s.App, "POST",
		fmt.Sprintf("/api/private/project/%d/issue", s.IdProject),
		`{"title":"pr-open mirror issue","description":"phase state map test issue body","estimated":0}`, s.OwnerToken)
	s.Require().Equal(http.StatusOK, issueRes.StatusCode)
	var iss model.Issue
	json.NewDecoder(issueRes.Body).Decode(&iss)

	ctx := context.Background()
	var idRun int64
	err := s.App.Pool.QueryRow(ctx, `
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		VALUES ($1, $2, $3, 'in_progress', '{"stages":[]}')
		RETURNING id_run
	`, iss.IdIssue, s.AgentUserID, s.IdProject).Scan(&idRun)
	s.Require().NoError(err)

	idGitIntegration := s.gitIntegration()
	agentRunRepo := injector.GetAgentRunRepository()
	dto := model.SetRunPrReq{
		PrUrl:            "https://github.com/bitmaster-sk/rurdesk/pull/1",
		PrId:             "1",
		PrHostType:       "github",
		BranchName:       "agent/test-branch",
		IdGitIntegration: idGitIntegration,
	}
	run, err := agentRunRepo.SetPrInfoFrom(ctx, idRun, dto, "in_progress")
	s.Require().NoError(err)
	s.Equal("pr_open", run.Phase)

	var idState *int64
	err = s.App.Pool.QueryRow(ctx,
		`SELECT id_state FROM issues.issue WHERE id_issue = $1`, iss.IdIssue).Scan(&idState)
	s.Require().NoError(err)
	s.Require().NotNil(idState)
	s.Equal(inQaStateID, *idState)

	s.App.Pool.Exec(ctx, `DELETE FROM agent.run WHERE id_run = $1`, idRun) //nolint:errcheck
	Request(s.T(), s.App, "PUT", s.url(), `{"mappings":[]}`, s.OwnerToken)
}

func (s *WorkflowEventMapSuite) Test_Mirror_SetPrInfoFrom_NoMapping_NoStateChange() {
	Request(s.T(), s.App, "PUT", s.url(), `{"mappings":[]}`, s.OwnerToken)

	issueRes := Request(s.T(), s.App, "POST",
		fmt.Sprintf("/api/private/project/%d/issue", s.IdProject),
		`{"title":"pr-open no mirror issue","description":"phase state map test issue body","estimated":0}`, s.OwnerToken)
	s.Require().Equal(http.StatusOK, issueRes.StatusCode)
	var iss model.Issue
	json.NewDecoder(issueRes.Body).Decode(&iss)
	originalState := iss.IdState

	ctx := context.Background()
	var idRun int64
	err := s.App.Pool.QueryRow(ctx, `
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		VALUES ($1, $2, $3, 'in_progress', '{"stages":[]}')
		RETURNING id_run
	`, iss.IdIssue, s.AgentUserID, s.IdProject).Scan(&idRun)
	s.Require().NoError(err)

	idGitIntegration := s.gitIntegration()
	agentRunRepo := injector.GetAgentRunRepository()
	dto := model.SetRunPrReq{
		PrUrl:            "https://github.com/bitmaster-sk/rurdesk/pull/2",
		PrId:             "2",
		PrHostType:       "github",
		BranchName:       "agent/test-branch-2",
		IdGitIntegration: idGitIntegration,
	}
	_, err = agentRunRepo.SetPrInfoFrom(ctx, idRun, dto, "in_progress")
	s.Require().NoError(err)

	s.Equal(originalState, s.loadIssueState(iss.IdIssue))

	s.App.Pool.Exec(ctx, `DELETE FROM agent.run WHERE id_run = $1`, idRun) //nolint:errcheck
}

func (s *WorkflowEventMapSuite) Test_Mirror_NoMapping_NoStateChange() {
	Request(s.T(), s.App, "PUT", s.url(), `{"mappings":[]}`, s.OwnerToken)

	ctx := context.Background()
	issueRes := Request(s.T(), s.App, "POST",
		fmt.Sprintf("/api/private/project/%d/issue", s.IdProject),
		`{"title":"no-mirror issue","description":"phase state map test issue body","estimated":0}`, s.OwnerToken)
	s.Require().Equal(http.StatusOK, issueRes.StatusCode)
	var iss model.Issue
	json.NewDecoder(issueRes.Body).Decode(&iss)
	originalState := iss.IdState

	var idRun int64
	err := s.App.Pool.QueryRow(ctx, `
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		VALUES ($1, $2, $3, 'queued', '{"stages":[]}')
		RETURNING id_run
	`, iss.IdIssue, s.AgentUserID, s.IdProject).Scan(&idRun)
	s.Require().NoError(err)

	agentRunRepo := injector.GetAgentRunRepository()
	_, err = agentRunRepo.TransitionPhase(ctx, idRun, "queued", "in_progress", "system", nil, "test")
	s.Require().NoError(err)

	s.Equal(originalState, s.loadIssueState(iss.IdIssue))

	s.App.Pool.Exec(ctx, `DELETE FROM agent.run WHERE id_run = $1`, idRun) //nolint:errcheck
}

func (s *WorkflowEventMapSuite) Test_Mirror_DeletedState_SkipsGracefully() {
	tempStateID := s.createState("TempMirrorState", false, false)

	body := fmt.Sprintf(`{"mappings":[{"event":"in_progress","idState":%d}]}`, tempStateID)
	putRes := Request(s.T(), s.App, "PUT", s.url(), body, s.OwnerToken)
	s.Require().Equal(http.StatusOK, putRes.StatusCode)

	// Delete the state — ON DELETE SET NULL in workflow_event_state_map. The state
	// is only referenced by the event map (no issues), so under the new
	// migrateTo contract the delete must explicitly say "unassign".
	deleteRes := Request(s.T(), s.App, "DELETE",
		fmt.Sprintf("/api/private/state/%d/project/%d?migrateTo=null", tempStateID, s.IdProject),
		"", s.OwnerToken)
	s.Require().Equal(http.StatusOK, deleteRes.StatusCode)

	ctx := context.Background()
	issueRes := Request(s.T(), s.App, "POST",
		fmt.Sprintf("/api/private/project/%d/issue", s.IdProject),
		`{"title":"deleted-state issue","description":"phase state map test issue body","estimated":0}`, s.OwnerToken)
	s.Require().Equal(http.StatusOK, issueRes.StatusCode)
	var iss model.Issue
	json.NewDecoder(issueRes.Body).Decode(&iss)

	var idRun int64
	err := s.App.Pool.QueryRow(ctx, `
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		VALUES ($1, $2, $3, 'queued', '{"stages":[]}')
		RETURNING id_run
	`, iss.IdIssue, s.AgentUserID, s.IdProject).Scan(&idRun)
	s.Require().NoError(err)

	agentRunRepo := injector.GetAgentRunRepository()
	run, err := agentRunRepo.TransitionPhase(ctx, idRun, "queued", "in_progress", "system", nil, "test")
	s.Require().NoError(err)
	s.Equal("in_progress", run.Phase)

	s.App.Pool.Exec(ctx, `DELETE FROM agent.run WHERE id_run = $1`, idRun) //nolint:errcheck
	Request(s.T(), s.App, "PUT", s.url(), `{"mappings":[]}`, s.OwnerToken)
}

func (s *WorkflowEventMapSuite) Test_Mirror_FailureDoesNotBlockPhaseTransition() {
	body := fmt.Sprintf(`{"mappings":[{"event":"in_progress","idState":%d}]}`, s.IdStateInProg)
	Request(s.T(), s.App, "PUT", s.url(), body, s.OwnerToken)

	ctx := context.Background()
	issueRes := Request(s.T(), s.App, "POST",
		fmt.Sprintf("/api/private/project/%d/issue", s.IdProject),
		`{"title":"mirror-fail issue","description":"phase state map test issue body","estimated":0}`, s.OwnerToken)
	s.Require().Equal(http.StatusOK, issueRes.StatusCode)
	var iss model.Issue
	json.NewDecoder(issueRes.Body).Decode(&iss)

	var idRun int64
	err := s.App.Pool.QueryRow(ctx, `
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		VALUES ($1, $2, $3, 'queued', '{"stages":[]}')
		RETURNING id_run
	`, iss.IdIssue, s.AgentUserID, s.IdProject).Scan(&idRun)
	s.Require().NoError(err)

	agentRunRepo := injector.GetAgentRunRepository()
	run, err := agentRunRepo.TransitionPhase(ctx, idRun, "queued", "in_progress", "system", nil, "test")
	s.Require().NoError(err)
	s.Equal("in_progress", run.Phase)

	s.App.Pool.Exec(ctx, `DELETE FROM agent.run WHERE id_run = $1`, idRun) //nolint:errcheck
	Request(s.T(), s.App, "PUT", s.url(), `{"mappings":[]}`, s.OwnerToken)
}

func (s *WorkflowEventMapSuite) Test_PhaseStateTransition_AppliesOnInsert() {
	queuedStateID := s.createState("Queued Mirror", false, false)
	s.mapEventTo("queued", queuedStateID)
	defer s.clearEventMap()

	iss := s.createIssue("insert mirror issue")

	ctx := context.Background()
	run, err := injector.GetAgentRunRepository().
		InsertForIssue(ctx, iss.IdIssue, s.AgentUserID, s.IdProject, json.RawMessage(`{"stages":[]}`))
	s.Require().NoError(err)
	defer s.App.Pool.Exec(ctx, `DELETE FROM agent.run WHERE id_run = $1`, run.IdRun) //nolint:errcheck

	idState := s.loadIssueState(iss.IdIssue)
	s.Require().NotNil(idState, "creating a queued run must apply the queued mapping")
	s.Equal(queuedStateID, *idState)
}

func (s *WorkflowEventMapSuite) Test_PhaseStateTransition_AppliesOnReconcileToPhase() {
	reconciledStateID := s.createState("Reconciled Mirror", false, false)
	s.mapEventTo("awaiting_approval", reconciledStateID)
	defer s.clearEventMap()

	iss := s.createIssue("reconcile mirror issue")

	ctx := context.Background()
	var idRun int64
	err := s.App.Pool.QueryRow(ctx, `
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		VALUES ($1, $2, $3, 'failed', '{"stages":[]}')
		RETURNING id_run
	`, iss.IdIssue, s.AgentUserID, s.IdProject).Scan(&idRun)
	s.Require().NoError(err)
	defer s.App.Pool.Exec(ctx, `DELETE FROM agent.run WHERE id_run = $1`, idRun) //nolint:errcheck

	run, err := injector.GetAgentRunRepository().
		ReconcileToPhase(ctx, idRun, "failed", "awaiting_approval", "gateway", "late completion")
	s.Require().NoError(err)
	s.Equal("awaiting_approval", run.Phase)

	idState := s.loadIssueState(iss.IdIssue)
	s.Require().NotNil(idState, "reconciling a crash-orphaned run must apply the mapping too")
	s.Equal(reconciledStateID, *idState)
}

func (s *WorkflowEventMapSuite) loadRunPhase(idRun int64) string {
	var phase string
	err := s.App.Pool.QueryRow(context.Background(),
		`SELECT phase FROM agent.run WHERE id_run = $1`, idRun).Scan(&phase)
	s.Require().NoError(err)
	return phase
}

func (s *WorkflowEventMapSuite) waitForIssueLockWaiter() {
	s.Require().Eventually(func() bool {
		var waiting int
		err := s.App.Pool.QueryRow(context.Background(), `
			SELECT count(*) FROM pg_stat_activity
			WHERE wait_event_type = 'Lock' AND query LIKE '%UPDATE issues.issue%'
		`).Scan(&waiting)
		return err == nil && waiting > 0
	}, 10*time.Second, 50*time.Millisecond, "the state write never reached the locked issue row")
}

func (s *WorkflowEventMapSuite) Test_PhaseStateTransition_PhaseIsNotVisibleBeforeTheState() {
	s.mapEventTo("done", s.IdStateDone)
	defer s.clearEventMap()

	iss := s.createIssue("atomic phase and state issue")

	ctx := context.Background()
	var idRun int64
	err := s.App.Pool.QueryRow(ctx, `
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		VALUES ($1, $2, $3, 'pr_open', '{"stages":[]}')
		RETURNING id_run
	`, iss.IdIssue, s.AgentUserID, s.IdProject).Scan(&idRun)
	s.Require().NoError(err)
	defer s.App.Pool.Exec(ctx, `DELETE FROM agent.run WHERE id_run = $1`, idRun) //nolint:errcheck

	blocker, err := s.App.Pool.Begin(ctx)
	s.Require().NoError(err)
	_, err = blocker.Exec(ctx, `SELECT id_issue FROM issues.issue WHERE id_issue = $1 FOR UPDATE`, iss.IdIssue)
	s.Require().NoError(err)

	transitioned := make(chan error, 1)
	go func() {
		_, txErr := injector.GetAgentRunRepository().
			TransitionPhase(ctx, idRun, "pr_open", "done", "system", nil, "PR merged")
		transitioned <- txErr
	}()

	s.waitForIssueLockWaiter()
	s.Equal("pr_open", s.loadRunPhase(idRun), "the phase must stay hidden while the mapped state is still unwritten")

	s.Require().NoError(blocker.Rollback(ctx))
	s.Require().NoError(<-transitioned)

	s.Equal("done", s.loadRunPhase(idRun))
	idState := s.loadIssueState(iss.IdIssue)
	s.Require().NotNil(idState)
	s.Equal(s.IdStateDone, *idState)
}

func TestWorkflowEventMapSuite(t *testing.T) {
	suite.Run(t, new(WorkflowEventMapSuite))
}
