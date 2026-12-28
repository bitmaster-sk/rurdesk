package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/suite"
)

const fleetURL = "/api/private/agent/fleet"

// AgentFleetSuite pins what GET /agent/fleet tells about agents to members of
// different projects. MemberA is a member of project A only, MemberB of project B
// only, and MemberA owns the conversations. Every test creates its own agent.
type AgentFleetSuite struct {
	suite.Suite
	App        *issue.Application
	AdminToken string
	MemberA    *model.User
	TokenA     string
	TokenB     string
	IdProjectA int64
	IdProjectB int64
	idsAgent   []int64
}

func TestAgentFleetSuite(t *testing.T) {
	suite.Run(t, new(AgentFleetSuite))
}

func (s *AgentFleetSuite) SetupSuite() {
	s.App = Setup(s.T())
	s.AdminToken = Token(s.T(), s.App)

	s.IdProjectA = createProject(s.T(), s.App, s.AdminToken, "fleet-project-a")
	s.IdProjectB = createProject(s.T(), s.App, s.AdminToken, "fleet-project-b")

	s.TokenA = createUserAsAdmin(s.T(), s.App, s.AdminToken,
		`{"name":"fleet member a","email":"fleet-member-a@test.sk","password":"kreslo"}`)
	s.TokenB = createUserAsAdmin(s.T(), s.App, s.AdminToken,
		`{"name":"fleet member b","email":"fleet-member-b@test.sk","password":"kreslo"}`)
	memberA, err := injector.GetUserRepository().LoadUserByEmail(context.Background(), "fleet-member-a@test.sk")
	s.Require().NoError(err)
	s.MemberA = memberA
	s.addMember(s.IdProjectA, memberA.IdUser)
	s.addMember(s.IdProjectB, idOfUser(s.T(), s.App, s.AdminToken, "fleet-member-b@test.sk"))
}

func (s *AgentFleetSuite) TearDownSuite() {
	ctx := context.Background()
	s.exec("DELETE FROM agent.conversation WHERE id_user_agent = ANY($1)", s.idsAgent)
	s.exec("DELETE FROM agent.gateway WHERE id_user_agent = ANY($1)", s.idsAgent)
	s.exec("DELETE FROM agent.task WHERE id_run IN (SELECT id_run FROM agent.run WHERE id_user_agent = ANY($1))", s.idsAgent)
	s.exec("DELETE FROM agent.run WHERE id_user_agent = ANY($1)", s.idsAgent)
	s.exec("DELETE FROM projects.project WHERE id_project IN ($1, $2)", s.IdProjectA, s.IdProjectB)
	s.App.Pool.Exec(ctx, "DELETE FROM users.user WHERE id_user = ANY($1)", s.idsAgent)
	s.App.Pool.Exec(ctx, "DELETE FROM users.user WHERE email LIKE 'fleet-%@test.sk'")
}

func (s *AgentFleetSuite) exec(sql string, args ...any) {
	s.T().Helper()
	_, err := s.App.Pool.Exec(context.Background(), sql, args...)
	s.Require().NoError(err)
}

func (s *AgentFleetSuite) addMember(idProject, idUser int64) {
	s.T().Helper()
	res := Request(s.T(), s.App, "POST", fmt.Sprintf("/api/private/project/%d/member/user", idProject),
		fmt.Sprintf(`{"idUser":%d,"role":"member"}`, idUser), s.AdminToken)
	s.Require().Equal(http.StatusOK, res.StatusCode, readBody(s.T(), res))
}

func (s *AgentFleetSuite) newAgent(name string, idsProject ...int64) int64 {
	s.T().Helper()
	idAgent, _ := s.newAgentWithKey(name, idsProject...)
	return idAgent
}

func (s *AgentFleetSuite) newAgentWithKey(name string, idsProject ...int64) (int64, string) {
	s.T().Helper()
	res := Request(s.T(), s.App, "POST", "/api/private/admin/user",
		fmt.Sprintf(`{"name":%q,"isAgent":true}`, name), s.AdminToken)
	s.Require().Equal(http.StatusOK, res.StatusCode)
	var created model.AdminCreateUserRes
	s.Require().NoError(json.NewDecoder(res.Body).Decode(&created))
	s.idsAgent = append(s.idsAgent, created.IdUser)
	for _, idProject := range idsProject {
		s.addMember(idProject, created.IdUser)
	}
	return created.IdUser, created.RawKey
}

func (s *AgentFleetSuite) newIssue(idProject, idAssignee int64, title string) model.Issue {
	s.T().Helper()
	res := Request(s.T(), s.App, "POST", fmt.Sprintf("/api/private/project/%d/issue", idProject),
		fmt.Sprintf(`{"title":%q,"description":"body","estimated":0}`, title), s.AdminToken)
	s.Require().Equal(http.StatusOK, res.StatusCode)
	var created model.Issue
	s.Require().NoError(json.NewDecoder(res.Body).Decode(&created))
	s.exec("UPDATE issues.issue SET assigned_to = $1 WHERE id_issue = $2", idAssignee, created.IdIssue)
	return created
}

func (s *AgentFleetSuite) newTask(idRun, idAgent int64, stage, status string) {
	s.T().Helper()
	task, err := injector.GetAgentTaskRepository().Insert(context.Background(), idRun, idAgent, stage, 1)
	s.Require().NoError(err)
	s.exec("UPDATE agent.task SET status = $2, started_at = now() WHERE id_task = $1", task.IdTask, status)
}

func (s *AgentFleetSuite) newIssueRun(idAgent int64, iss model.Issue, phase string) int64 {
	s.T().Helper()
	run, err := injector.GetAgentRunRepository().InsertForIssue(context.Background(), iss.IdIssue, idAgent, iss.IdProject, emptyStagePlan(s.T()))
	s.Require().NoError(err)
	s.exec("UPDATE agent.run SET phase = $2 WHERE id_run = $1", run.IdRun, phase)
	return run.IdRun
}

// executing gives the agent a new issue whose implementation stage runs right now.
func (s *AgentFleetSuite) executing(idAgent, idProject int64, title string) model.Issue {
	s.T().Helper()
	iss := s.newIssue(idProject, idAgent, title)
	idRun := s.newIssueRun(idAgent, iss, "in_progress")
	s.newTask(idRun, idAgent, "design", "completed")
	s.newTask(idRun, idAgent, "implementation", "active")
	return iss
}

// awaitingApproval gives the agent a new issue whose design waits for an approval.
func (s *AgentFleetSuite) awaitingApproval(idAgent, idProject int64, title string) model.Issue {
	s.T().Helper()
	iss := s.newIssue(idProject, idAgent, title)
	idRun := s.newIssueRun(idAgent, iss, "awaiting_approval")
	s.newTask(idRun, idAgent, "brainstorming", "completed")
	s.newTask(idRun, idAgent, "design", "completed")
	return iss
}

// newChat creates a conversation of MemberA with a chat run in the given phase.
func (s *AgentFleetSuite) newChat(idAgent int64, idProject *int64, phase string) int64 {
	s.T().Helper()
	ctx := context.Background()
	s.exec("INSERT INTO agent.gateway (id_user_agent, gateway_url, webhook_secret) VALUES ($1, 'http://gateway.test', decode('00','hex'))", idAgent)
	conversation, err := injector.GetAgentConversationService().CreateConversation(ctx, s.MemberA,
		model.CreateAgentConversationReq{IdUserAgent: idAgent, IdProject: idProject})
	s.Require().NoError(err)
	run, err := injector.GetAgentRunRepository().InsertForConversation(ctx, idAgent, idProject)
	s.Require().NoError(err)
	s.exec("UPDATE agent.run SET phase = $2 WHERE id_run = $1", run.IdRun, phase)
	s.exec("UPDATE agent.conversation SET id_run = $2 WHERE id_conversation = $1", conversation.IdConversation, run.IdRun)
	return run.IdRun
}

func (s *AgentFleetSuite) fleet(token string) []model.AgentFleetItem {
	s.T().Helper()
	res := Request(s.T(), s.App, "GET", fleetURL, "", token)
	body := readBody(s.T(), res)
	s.Require().Equal(http.StatusOK, res.StatusCode, body)
	var items []model.AgentFleetItem
	s.Require().NoError(json.Unmarshal([]byte(body), &items))
	return items
}

func (s *AgentFleetSuite) hasAgent(token string, idAgent int64) bool {
	return slices.ContainsFunc(s.fleet(token), func(item model.AgentFleetItem) bool { return item.IdUserAgent == idAgent })
}

func (s *AgentFleetSuite) item(token string, idAgent int64) model.AgentFleetItem {
	s.T().Helper()
	for _, item := range s.fleet(token) {
		if item.IdUserAgent == idAgent {
			return item
		}
	}
	s.FailNow(fmt.Sprintf("agent %d is not in the fleet", idAgent))
	return model.AgentFleetItem{}
}

func issueWork(iss model.Issue, stage string) model.AgentFleetWork {
	return model.AgentFleetWork{
		IdProject:     iss.IdProject,
		IdIssuePublic: ptr(iss.IdIssuePublic),
		IssueTitle:    ptr(iss.Title),
		Stage:         stage,
	}
}

func idleItem(idAgent int64) model.AgentFleetItem {
	return model.AgentFleetItem{IdUserAgent: idAgent, State: "idle", Waiting: []model.AgentFleetWork{}}
}

func hiddenWorkItem(idAgent int64) model.AgentFleetItem {
	return model.AgentFleetItem{IdUserAgent: idAgent, State: "working", IsBusy: true, Waiting: []model.AgentFleetWork{}}
}

func (s *AgentFleetSuite) TestMemberSeesOnlyAgentsOfOwnProjects() {
	inA := s.newAgent("fleet in a", s.IdProjectA)
	inB := s.newAgent("fleet in b", s.IdProjectB)

	s.True(s.hasAgent(s.TokenA, inA))
	s.False(s.hasAgent(s.TokenA, inB))
	s.True(s.hasAgent(s.TokenB, inB))
	s.False(s.hasAgent(s.TokenB, inA))
}

func (s *AgentFleetSuite) TestAgentOfAProjectTeamIsListed() {
	idAgent := s.newAgent("fleet by team")
	var idTeam int64
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(),
		"INSERT INTO users.team (name) VALUES ('fleet team') RETURNING id_team").Scan(&idTeam))
	defer s.exec("DELETE FROM users.team WHERE id_team = $1", idTeam)
	s.exec("INSERT INTO users.user_team (id_user, id_team) VALUES ($1, $2)", idAgent, idTeam)
	s.exec("INSERT INTO projects.project_team (id_project, id_team) VALUES ($1, $2)", s.IdProjectA, idTeam)

	s.True(s.hasAgent(s.TokenA, idAgent))
	s.False(s.hasAgent(s.TokenB, idAgent))
}

func (s *AgentFleetSuite) TestRunOfAnotherProjectIsWorkingWithoutDetail() {
	idAgent := s.newAgent("fleet two projects", s.IdProjectA, s.IdProjectB)
	iss := s.executing(idAgent, s.IdProjectA, "fleet work in a")

	s.Equal(model.AgentFleetItem{
		IdUserAgent: idAgent,
		State:       "working",
		IsBusy:      true,
		Waiting:     []model.AgentFleetWork{},
		Working:     ptr(issueWork(iss, "implementation")),
	}, s.item(s.TokenA, idAgent))
	s.Equal(hiddenWorkItem(idAgent), s.item(s.TokenB, idAgent))
}

func (s *AgentFleetSuite) TestProjectMemberDoesNotSeeAForeignChatRun() {
	idAgent := s.newAgent("fleet chat", s.IdProjectA)
	s.newTask(s.newChat(idAgent, ptr(s.IdProjectA), "in_progress"), idAgent, "chat", "active")

	s.Equal(hiddenWorkItem(idAgent), s.item(s.AdminToken, idAgent))
	s.Equal(hiddenWorkItem(idAgent), s.item(s.TokenA, idAgent), "the owner sees a busy agent too")
}

func (s *AgentFleetSuite) TestChatWithoutAProjectMakesTheAgentBusy() {
	idAgent := s.newAgent("fleet global chat", s.IdProjectA, s.IdProjectB)
	s.newTask(s.newChat(idAgent, nil, "in_progress"), idAgent, "chat", "active")

	s.Equal(hiddenWorkItem(idAgent), s.item(s.TokenB, idAgent))
}

func (s *AgentFleetSuite) TestChatBetweenTurnsIsIdle() {
	idAgent := s.newAgent("fleet quiet chat", s.IdProjectA)
	s.newTask(s.newChat(idAgent, ptr(s.IdProjectA), "awaiting_input"), idAgent, "chat", "completed")

	s.Equal(idleItem(idAgent), s.item(s.TokenA, idAgent))
	s.Equal(idleItem(idAgent), s.item(s.AdminToken, idAgent))
}

func (s *AgentFleetSuite) TestAwaitingIssueWinsOverARunningOne() {
	idAgent := s.newAgent("fleet waiting and working", s.IdProjectA)
	waiting := s.awaitingApproval(idAgent, s.IdProjectA, "fleet waits")
	working := s.executing(idAgent, s.IdProjectA, "fleet works")

	s.Equal(model.AgentFleetItem{
		IdUserAgent: idAgent,
		State:       "waiting",
		IsBusy:      true,
		Waiting:     []model.AgentFleetWork{issueWork(waiting, "design")},
		Working:     ptr(issueWork(working, "implementation")),
	}, s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestWaitingListsOnlyIssuesOfVisibleProjects() {
	idAgent := s.newAgent("fleet many waiting", s.IdProjectA, s.IdProjectB)
	first := s.awaitingApproval(idAgent, s.IdProjectA, "fleet first")
	foreign := s.awaitingApproval(idAgent, s.IdProjectB, "fleet foreign")
	second := s.awaitingApproval(idAgent, s.IdProjectA, "fleet second")

	itemA := s.item(s.TokenA, idAgent)
	s.Equal("waiting", itemA.State)
	s.False(itemA.IsBusy)
	s.Equal([]model.AgentFleetWork{issueWork(second, "design"), issueWork(first, "design")}, itemA.Waiting)
	s.Equal([]model.AgentFleetWork{issueWork(foreign, "design")}, s.item(s.TokenB, idAgent).Waiting)
}

func (s *AgentFleetSuite) TestQuestionWaitsForAPerson() {
	idAgent := s.newAgent("fleet question", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "fleet question")
	s.newTask(s.newIssueRun(idAgent, iss, "awaiting_input"), idAgent, "brainstorming", "completed")

	s.Equal([]model.AgentFleetWork{issueWork(iss, "brainstorming")}, s.item(s.TokenA, idAgent).Waiting)
}

func (s *AgentFleetSuite) TestAwaitingRunWithoutATaskHasNoStage() {
	idAgent := s.newAgent("fleet no task", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "fleet no task")
	s.newIssueRun(idAgent, iss, "awaiting_input")

	s.Equal([]model.AgentFleetWork{issueWork(iss, "")}, s.item(s.TokenA, idAgent).Waiting)
}

func (s *AgentFleetSuite) TestAwaitingRunOfAClosedIssueIsIdle() {
	idAgent := s.newAgent("fleet closed", s.IdProjectA)
	iss := s.awaitingApproval(idAgent, s.IdProjectA, "fleet closed")
	s.exec("UPDATE issues.issue SET id_state = (SELECT id_state FROM issues.state WHERE final ORDER BY id_state LIMIT 1) WHERE id_issue = $1", iss.IdIssue)

	s.Equal(idleItem(idAgent), s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestAwaitingRunOfAnIssueWithoutAStateWaits() {
	idAgent := s.newAgent("fleet stateless", s.IdProjectA)
	iss := s.awaitingApproval(idAgent, s.IdProjectA, "fleet stateless")
	s.exec("UPDATE issues.issue SET id_state = NULL WHERE id_issue = $1", iss.IdIssue)

	s.Equal([]model.AgentFleetWork{issueWork(iss, "design")}, s.item(s.TokenA, idAgent).Waiting)
}

func (s *AgentFleetSuite) TestParkedAwaitingRunIsIdle() {
	idAgent := s.newAgent("fleet parked", s.IdProjectA)
	iss := s.awaitingApproval(idAgent, s.IdProjectA, "fleet parked")
	s.exec("UPDATE issues.issue SET assigned_to = $1 WHERE id_issue = $2", s.MemberA.IdUser, iss.IdIssue)

	s.Equal(idleItem(idAgent), s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestReassignedRunKeepsTheAgentOfTheActiveTaskBusy() {
	original := s.newAgent("fleet original", s.IdProjectA)
	successor := s.newAgent("fleet successor", s.IdProjectA)
	iss := s.executing(original, s.IdProjectA, "fleet reassigned")
	run, err := injector.GetAgentRunRepository().LoadActiveByIssue(context.Background(), iss.IdIssue)
	s.Require().NoError(err)
	_, err = injector.GetAgentRunRepository().ReassignAgent(context.Background(), run.IdRun, successor)
	s.Require().NoError(err)

	s.Equal(ptr(issueWork(iss, "implementation")), s.item(s.TokenA, original).Working)
	s.Equal(idleItem(successor), s.item(s.TokenA, successor))
}

func (s *AgentFleetSuite) TestReleaseNotesRunNamesTheRelease() {
	idAgent := s.newAgent("fleet release", s.IdProjectA)
	var idRelease int64
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(),
		"INSERT INTO issues.release (id_project, name) VALUES ($1, 'fleet 1.4.0') RETURNING id_release", s.IdProjectA).Scan(&idRelease))
	run, err := injector.GetAgentRunRepository().InsertForRelease(context.Background(), idRelease, idAgent, s.IdProjectA, emptyStagePlan(s.T()))
	s.Require().NoError(err)
	s.exec("UPDATE agent.run SET phase = 'in_progress' WHERE id_run = $1", run.IdRun)
	s.newTask(run.IdRun, idAgent, "release_notes", "active")

	s.Equal(model.AgentFleetItem{
		IdUserAgent: idAgent,
		State:       "working",
		IsBusy:      true,
		Waiting:     []model.AgentFleetWork{},
		Working:     &model.AgentFleetWork{IdProject: s.IdProjectA, ReleaseName: ptr("fleet 1.4.0"), Stage: "release_notes"},
	}, s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestInactiveAgentIsNotListed() {
	idAgent := s.newAgent("fleet inactive", s.IdProjectA)
	s.exec("UPDATE users.user SET is_active = false WHERE id_user = $1", idAgent)

	s.False(s.hasAgent(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestInstanceAdminSeesProjectsWithoutMembership() {
	idProject := createProject(s.T(), s.App, s.AdminToken, "fleet-project-foreign")
	defer s.exec("DELETE FROM projects.project WHERE id_project = $1", idProject)
	idAgent := s.newAgent("fleet admin view", idProject)
	iss := s.awaitingApproval(idAgent, idProject, "fleet admin view")
	idAdmin := idOfUser(s.T(), s.App, s.AdminToken, "test@test.sk")
	s.exec("DELETE FROM projects.project_user WHERE id_project = $1 AND id_user = $2", idProject, idAdmin)

	s.Equal([]model.AgentFleetWork{issueWork(iss, "design")}, s.item(s.AdminToken, idAgent).Waiting)
	s.exec("DELETE FROM agent.task WHERE id_user_agent = $1", idAgent)
}

func (s *AgentFleetSuite) TestUserWithoutProjectsGetsAnEmptyList() {
	outsider := createUserAsAdmin(s.T(), s.App, s.AdminToken,
		`{"name":"fleet outsider","email":"fleet-outsider@test.sk","password":"kreslo"}`)

	res := Request(s.T(), s.App, "GET", fleetURL, "", outsider)

	s.Equal(http.StatusOK, res.StatusCode)
	s.JSONEq(`[]`, readBody(s.T(), res))
}

func (s *AgentFleetSuite) TestRowsAreSortedByAgent() {
	// Joined in the opposite order than created.
	first := s.newAgent("fleet sort 1")
	second := s.newAgent("fleet sort 2")
	s.addMember(s.IdProjectA, second)
	s.addMember(s.IdProjectA, first)

	items := s.fleet(s.TokenA)

	s.True(slices.IsSortedFunc(items, func(a, b model.AgentFleetItem) int { return int(a.IdUserAgent - b.IdUserAgent) }))
	s.GreaterOrEqual(len(items), 2)
}

func (s *AgentFleetSuite) TestAgentKeyReadsTheFleetAndAChatTurnDoesNot() {
	idAgent, key := s.newAgentWithKey("fleet key", s.IdProjectA)
	idRun := s.newChat(idAgent, ptr(s.IdProjectA), "in_progress")
	s.newTask(idRun, idAgent, "chat", "active")
	runToken, hash, err := agent.MintRunToken()
	s.Require().NoError(err)
	s.Require().NoError(injector.GetAgentRunRepository().SetRunToken(context.Background(), idRun, hash, time.Now().Add(time.Hour)))

	s.True(s.hasAgent(key, idAgent))
	s.Equal(http.StatusForbidden, Request(s.T(), s.App, "GET", fleetURL, "", runToken).StatusCode)
	s.Equal(http.StatusUnauthorized, Request(s.T(), s.App, "GET", fleetURL, "", "").StatusCode)
}

func (s *AgentFleetSuite) TestJsonContract() {
	idAgent := s.newAgent("fleet contract", s.IdProjectA)
	waiting := s.awaitingApproval(idAgent, s.IdProjectA, "fleet contract")
	idIdle := s.newAgent("fleet contract idle", s.IdProjectA)

	res := Request(s.T(), s.App, "GET", fleetURL, "", s.TokenA)
	s.Require().Equal(http.StatusOK, res.StatusCode)
	var items []json.RawMessage
	s.Require().NoError(json.NewDecoder(res.Body).Decode(&items))
	rawOf := func(idUserAgent int64) string {
		for _, raw := range items {
			var item model.AgentFleetItem
			s.Require().NoError(json.Unmarshal(raw, &item))
			if item.IdUserAgent == idUserAgent {
				return string(raw)
			}
		}
		s.FailNow("agent is not in the fleet")
		return ""
	}

	s.JSONEq(fmt.Sprintf(`{
		"idUserAgent": %d, "state": "waiting", "isBusy": false,
		"waiting": [{"idProject": %d, "idIssuePublic": %d, "issueTitle": "fleet contract", "releaseName": null, "stage": "design"}],
		"working": null
	}`, idAgent, s.IdProjectA, waiting.IdIssuePublic), rawOf(idAgent))
	s.JSONEq(fmt.Sprintf(`{"idUserAgent": %d, "state": "idle", "isBusy": false, "waiting": [], "working": null}`, idIdle), rawOf(idIdle))
}
