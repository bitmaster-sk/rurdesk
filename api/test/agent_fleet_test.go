package test

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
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
	s.assign(created, idAssignee)
	return created
}

func (s *AgentFleetSuite) newTask(idRun, idAgent int64, stage, status string) int64 {
	s.T().Helper()
	task, err := injector.GetAgentTaskRepository().Insert(context.Background(), idRun, idAgent, stage, 1)
	s.Require().NoError(err)
	s.exec("UPDATE agent.task SET status = $2, started_at = now() WHERE id_task = $1", task.IdTask, status)
	return task.IdTask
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

// failing gives the agent a new issue whose design failed.
func (s *AgentFleetSuite) failing(idAgent, idProject int64, title string) (model.Issue, int64) {
	s.T().Helper()
	iss := s.newIssue(idProject, idAgent, title)
	idRun := s.newIssueRun(idAgent, iss, "in_progress")
	s.newTask(idRun, idAgent, "design", "failed")
	s.transition(idRun, "in_progress", "failed")
	return iss, idRun
}

func (s *AgentFleetSuite) transition(idRun int64, from, to string) {
	s.T().Helper()
	_, err := injector.GetAgentRunRepository().TransitionPhase(context.Background(), idRun, from, to, "system", nil, "")
	s.Require().NoError(err)
}

func (s *AgentFleetSuite) assign(iss model.Issue, idUser int64) {
	s.T().Helper()
	s.exec("UPDATE issues.issue SET assigned_to = $1 WHERE id_issue = $2", idUser, iss.IdIssue)
}

func (s *AgentFleetSuite) closeIssue(iss model.Issue) {
	s.T().Helper()
	s.exec("UPDATE issues.issue SET id_state = (SELECT id_state FROM issues.state WHERE final ORDER BY id_state LIMIT 1) WHERE id_issue = $1", iss.IdIssue)
}

func (s *AgentFleetSuite) newRelease(name string) int64 {
	s.T().Helper()
	var idRelease int64
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(),
		"INSERT INTO issues.release (id_project, name) VALUES ($1, $2) RETURNING id_release", s.IdProjectA, name).Scan(&idRelease))
	return idRelease
}

func (s *AgentFleetSuite) newReleaseRun(idAgent, idRelease int64, phase string) int64 {
	s.T().Helper()
	run, err := injector.GetAgentRunRepository().InsertForRelease(context.Background(), idRelease, idAgent, s.IdProjectA, emptyStagePlan(s.T()))
	s.Require().NoError(err)
	s.exec("UPDATE agent.run SET phase = $2 WHERE id_run = $1", run.IdRun, phase)
	return run.IdRun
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

// item leaves out the start of the running attempt, which differs with every test run.
func (s *AgentFleetSuite) item(token string, idAgent int64) model.AgentFleetItem {
	s.T().Helper()
	item := s.itemWithTimes(token, idAgent)
	if item.Working != nil {
		s.NotNil(item.Working.RunningSince)
		item.Working.RunningSince = nil
	}
	return item
}

func (s *AgentFleetSuite) itemWithTimes(token string, idAgent int64) model.AgentFleetItem {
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
		IdProject:     ptr(iss.IdProject),
		IdIssuePublic: ptr(iss.IdIssuePublic),
		IssueTitle:    ptr(iss.Title),
		Stage:         stage,
	}
}

func waitingWork(iss model.Issue, stage, reason string) model.AgentFleetWork {
	work := issueWork(iss, stage)
	work.WaitReason = &reason
	return work
}

func idleItem(idAgent int64) model.AgentFleetItem {
	return model.AgentFleetItem{IdUserAgent: idAgent, State: "idle", Waiting: []model.AgentFleetWork{}, Failed: []model.AgentFleetWork{}}
}

func hiddenWorkItem(idAgent int64) model.AgentFleetItem {
	return model.AgentFleetItem{IdUserAgent: idAgent, State: "working", IsBusy: true, Waiting: []model.AgentFleetWork{}, Failed: []model.AgentFleetWork{}}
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
		Failed:      []model.AgentFleetWork{},
		Working:     ptr(issueWork(iss, "implementation")),
	}, s.item(s.TokenA, idAgent))
	s.Equal(hiddenWorkItem(idAgent), s.item(s.TokenB, idAgent))
}

func (s *AgentFleetSuite) chatWork(idRun int64, idProject *int64, title string) *model.AgentFleetWork {
	s.T().Helper()
	var idConversation int64
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(),
		"UPDATE agent.conversation SET title = $2 WHERE id_run = $1 RETURNING id_conversation", idRun, title).Scan(&idConversation))
	return &model.AgentFleetWork{IdProject: idProject, IdConversation: &idConversation, ConversationTitle: &title, Stage: "chat"}
}

func (s *AgentFleetSuite) TestOnlyTheOwnerSeesWhichChatTheAgentAnswers() {
	idAgent := s.newAgent("fleet chat", s.IdProjectA)
	idRun := s.newChat(idAgent, ptr(s.IdProjectA), "in_progress")
	s.newTask(idRun, idAgent, "chat", "active")
	owned := hiddenWorkItem(idAgent)
	owned.Working = s.chatWork(idRun, ptr(s.IdProjectA), "fleet private title")

	s.Equal(hiddenWorkItem(idAgent), s.item(s.AdminToken, idAgent))
	s.Equal(owned, s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestOnlyTheOwnerSeesWhichReportTheAgentBuilds() {
	idAgent := s.newAgent("fleet report", s.IdProjectA)
	idRun := s.newChat(idAgent, ptr(s.IdProjectA), "in_progress")
	var idReport int64
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(), `
		INSERT INTO issues.report (id_project, name, definition, create_by, is_shared) VALUES ($1, 'fleet private report', '{}', $2, true)
		RETURNING id_report`, s.IdProjectA, s.MemberA.IdUser).Scan(&idReport))
	s.exec("UPDATE agent.run SET kind = 'report' WHERE id_run = $1", idRun)
	s.exec("UPDATE agent.conversation SET id_report = $2 WHERE id_run = $1", idRun, idReport)
	s.newTask(idRun, idAgent, "report", "active")
	owned := hiddenWorkItem(idAgent)
	owned.Working = s.chatWork(idRun, ptr(s.IdProjectA), "make it wider")
	owned.Working.IdReport, owned.Working.ReportName, owned.Working.Stage = &idReport, ptr("fleet private report"), "report"

	s.Equal(hiddenWorkItem(idAgent), s.item(s.AdminToken, idAgent))
	s.Equal(owned, s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestChatWithoutAProjectMakesTheAgentBusy() {
	idAgent := s.newAgent("fleet global chat", s.IdProjectA, s.IdProjectB)
	idRun := s.newChat(idAgent, nil, "in_progress")
	s.newTask(idRun, idAgent, "chat", "active")
	owned := hiddenWorkItem(idAgent)
	owned.Working = s.chatWork(idRun, nil, "")

	s.Equal(hiddenWorkItem(idAgent), s.item(s.TokenB, idAgent))
	s.Equal(owned, s.item(s.TokenA, idAgent))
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
		Waiting:     []model.AgentFleetWork{waitingWork(waiting, "design", "approval")},
		Failed:      []model.AgentFleetWork{},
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
	s.Equal([]model.AgentFleetWork{waitingWork(second, "design", "approval"), waitingWork(first, "design", "approval")}, itemA.Waiting)
	s.True(itemA.IsHiddenWaiting)
	s.Equal([]model.AgentFleetWork{waitingWork(foreign, "design", "approval")}, s.item(s.TokenB, idAgent).Waiting)
}

func (s *AgentFleetSuite) TestHiddenWorkShowsInTheStateWithoutDetail() {
	waiting := s.newAgent("fleet hidden waiting", s.IdProjectA, s.IdProjectB)
	s.awaitingApproval(waiting, s.IdProjectA, "fleet secret waiting")
	failed := s.newAgent("fleet hidden failed", s.IdProjectA, s.IdProjectB)
	s.failing(failed, s.IdProjectA, "fleet secret failed")

	wantWaiting := idleItem(waiting)
	wantWaiting.State, wantWaiting.IsHiddenWaiting = "waiting_others", true
	s.Equal(wantWaiting, s.item(s.TokenB, waiting))
	wantFailed := idleItem(failed)
	wantFailed.State, wantFailed.IsHiddenFailed = "failed", true
	s.Equal(wantFailed, s.item(s.TokenB, failed))
	s.Equal("waiting", s.item(s.TokenA, waiting).State)
	s.Equal("failed", s.item(s.TokenA, failed).State)
}

func (s *AgentFleetSuite) TestQuestionWaitsForAPerson() {
	idAgent := s.newAgent("fleet question", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "fleet question")
	s.newTask(s.newIssueRun(idAgent, iss, "awaiting_input"), idAgent, "brainstorming", "completed")

	s.Equal([]model.AgentFleetWork{waitingWork(iss, "brainstorming", "answer")}, s.item(s.TokenA, idAgent).Waiting)
}

func (s *AgentFleetSuite) TestAwaitingRunWithoutATaskHasNoStage() {
	idAgent := s.newAgent("fleet no task", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "fleet no task")
	s.newIssueRun(idAgent, iss, "awaiting_input")

	s.Equal([]model.AgentFleetWork{waitingWork(iss, "", "answer")}, s.item(s.TokenA, idAgent).Waiting)
}

func (s *AgentFleetSuite) TestAwaitingRunOfAClosedIssueIsIdle() {
	idAgent := s.newAgent("fleet closed", s.IdProjectA)
	iss := s.awaitingApproval(idAgent, s.IdProjectA, "fleet closed")
	s.closeIssue(iss)

	s.Equal(idleItem(idAgent), s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestAwaitingRunOfAnIssueWithoutAStateWaits() {
	idAgent := s.newAgent("fleet stateless", s.IdProjectA)
	iss := s.awaitingApproval(idAgent, s.IdProjectA, "fleet stateless")
	s.exec("UPDATE issues.issue SET id_state = NULL WHERE id_issue = $1", iss.IdIssue)

	s.Equal([]model.AgentFleetWork{waitingWork(iss, "design", "approval")}, s.item(s.TokenA, idAgent).Waiting)
}

func (s *AgentFleetSuite) TestParkedAwaitingRunIsIdle() {
	idAgent := s.newAgent("fleet parked", s.IdProjectA)
	iss := s.awaitingApproval(idAgent, s.IdProjectA, "fleet parked")
	s.assign(iss, s.MemberA.IdUser)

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

	s.newIssueRun(successor, s.newIssue(s.IdProjectA, successor, "fleet behind reassigned"), "queued")
	queued := s.item(s.TokenA, successor)
	s.Equal("queued", queued.State)
	s.Equal(1, queued.QueueCount)
	s.Equal("working", s.item(s.TokenA, original).State)
}

func (s *AgentFleetSuite) TestReleaseNotesRunNamesTheRelease() {
	idAgent := s.newAgent("fleet release", s.IdProjectA)
	idRelease := s.newRelease("fleet 1.4.0")
	s.newTask(s.newReleaseRun(idAgent, idRelease, "in_progress"), idAgent, "release_notes", "active")

	s.Equal(model.AgentFleetItem{
		IdUserAgent: idAgent,
		State:       "working",
		IsBusy:      true,
		Waiting:     []model.AgentFleetWork{},
		Failed:      []model.AgentFleetWork{},
		Working:     &model.AgentFleetWork{IdProject: ptr(s.IdProjectA), IdRelease: &idRelease, ReleaseName: ptr("fleet 1.4.0"), Stage: "release_notes"},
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

	s.Equal([]model.AgentFleetWork{waitingWork(iss, "design", "approval")}, s.item(s.AdminToken, idAgent).Waiting)
	s.exec("DELETE FROM agent.task WHERE id_user_agent = $1", idAgent)
}

func (s *AgentFleetSuite) TestUserWithoutProjectsGetsAnEmptyList() {
	outsider := createUserAsAdmin(s.T(), s.App, s.AdminToken,
		`{"name":"fleet outsider","email":"fleet-outsider@test.sk","password":"kreslo"}`)

	res := Request(s.T(), s.App, "GET", fleetURL, "", outsider)

	s.Equal(http.StatusOK, res.StatusCode)
	s.JSONEq(`[]`, readBody(s.T(), res))
}

func (s *AgentFleetSuite) TestVisibleProjectsAreThoseOfTheUserTheirTeamsAndAllForAnAdmin() {
	ctx := context.Background()
	acl := injector.GetAclService()
	createUserAsAdmin(s.T(), s.App, s.AdminToken, `{"name":"fleet by team","email":"fleet-by-team@test.sk","password":"kreslo"}`)
	createUserAsAdmin(s.T(), s.App, s.AdminToken, `{"name":"fleet nowhere","email":"fleet-nowhere@test.sk","password":"kreslo"}`)
	idByTeam := idOfUser(s.T(), s.App, s.AdminToken, "fleet-by-team@test.sk")
	var idTeam int64
	s.Require().NoError(s.App.Pool.QueryRow(ctx,
		"INSERT INTO users.team (name) VALUES ('fleet visibility team') RETURNING id_team").Scan(&idTeam))
	defer s.exec("DELETE FROM users.team WHERE id_team = $1", idTeam)
	s.exec("INSERT INTO users.user_team (id_user, id_team) VALUES ($1, $2)", idByTeam, idTeam)
	s.exec("INSERT INTO projects.project_team (id_project, id_team) VALUES ($1, $3), ($2, $3)", s.IdProjectA, s.IdProjectB, idTeam)
	s.addMember(s.IdProjectA, idByTeam)
	idAdmin := s.idAdmin()
	idNowhere := idOfUser(s.T(), s.App, s.AdminToken, "fleet-nowhere@test.sk")
	const idUnknown int64 = 1 << 40
	var idsEvery []int64
	s.Require().NoError(s.App.Pool.QueryRow(ctx, "SELECT array_agg(id_project) FROM projects.project").Scan(&idsEvery))
	wants := map[int64][]int64{
		s.MemberA.IdUser: {s.IdProjectA},
		idByTeam:         {s.IdProjectA, s.IdProjectB},
		idAdmin:          idsEvery,
		idNowhere:        {},
		idUnknown:        {},
	}

	byUser, err := acl.LoadVisibleProjectIdsByUsers(ctx, slices.Collect(maps.Keys(wants)))

	s.Require().NoError(err)
	for idUser, want := range wants {
		s.ElementsMatch(want, byUser[idUser])
		idsProject, err := acl.LoadVisibleProjectIds(ctx, idUser)
		s.Require().NoError(err)
		s.NotNil(idsProject)
		s.ElementsMatch(want, idsProject)
		projects, err := acl.LoadVisibleProjects(ctx, idUser)
		s.Require().NoError(err)
		s.Len(projects, len(want))
	}

	scoped := extctx.WithRunScope(ctx, extctx.RunScope{IdsProject: []int64{s.IdProjectB}})
	projects, err := acl.LoadVisibleProjects(scoped, idByTeam)
	s.Require().NoError(err)
	s.Require().Len(projects, 1)
	s.Equal(s.IdProjectB, projects[0].IdProject)
}

func (s *AgentFleetSuite) TestFleetOfManyViewersMatchesThatOfEachViewer() {
	ctx := context.Background()
	shared := s.newAgent("fleet shared", s.IdProjectA, s.IdProjectB)
	s.newAgent("fleet only a", s.IdProjectA)
	s.executing(shared, s.IdProjectA, "fleet shared in a")
	s.awaitingApproval(shared, s.IdProjectB, "fleet shared in b")
	viewers := []model.RunViewer{
		{IdUser: s.MemberA.IdUser, IdsProject: []int64{s.IdProjectA}},
		{IdUser: 1 << 40, IdsProject: []int64{s.IdProjectB}},
		{IdUser: 1 << 41},
	}

	fleets, err := injector.GetFleetReader().LoadForViewers(ctx, viewers)

	s.Require().NoError(err)
	s.Require().Len(fleets, len(viewers))
	for i, viewer := range viewers {
		want, err := injector.GetFleetReader().Load(ctx, viewer)
		s.Require().NoError(err)
		s.Equal(want, fleets[i])
	}
	sharedItem := func(fleet []*model.AgentFleetItem) *model.AgentFleetItem {
		return fleet[slices.IndexFunc(fleet, func(item *model.AgentFleetItem) bool { return item.IdUserAgent == shared })]
	}
	s.Equal("fleet shared in a", *sharedItem(fleets[0]).Working.IssueTitle)
	s.Empty(sharedItem(fleets[0]).Waiting)
	s.Nil(sharedItem(fleets[1]).Working)
	s.Equal("fleet shared in b", *sharedItem(fleets[1]).Waiting[0].IssueTitle)
	s.Equal([]*model.AgentFleetItem{}, fleets[2])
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
		"idUserAgent": %d, "state": "waiting", "offlineSince": null, "isBusy": false, "queueCount": 0,
		"waiting": [{
			"idProject": %d, "idIssuePublic": %d, "issueTitle": "fleet contract", "idRelease": null, "releaseName": null,
			"idConversation": null, "conversationTitle": null, "idReport": null, "reportName": null,
			"stage": "design", "elapsedMs": 0, "runningSince": null, "isStale": false, "waitReason": "approval"
		}],
		"failed": [], "working": null, "isHiddenWaiting": false, "isHiddenFailed": false
	}`, idAgent, s.IdProjectA, waiting.IdIssuePublic), rawOf(idAgent))
	s.JSONEq(fmt.Sprintf(`{
		"idUserAgent": %d, "state": "idle", "offlineSince": null, "isBusy": false, "queueCount": 0, "waiting": [], "failed": [], "working": null,
		"isHiddenWaiting": false, "isHiddenFailed": false
	}`, idIdle), rawOf(idIdle))
}

func (s *AgentFleetSuite) TestFailedRunCountsUntilANewerRunOfTheIssue() {
	idAgent := s.newAgent("fleet failed", s.IdProjectA)
	iss, _ := s.failing(idAgent, s.IdProjectA, "fleet failed")

	failed := s.item(s.TokenA, idAgent)
	s.Equal("failed", failed.State)
	s.Equal([]model.AgentFleetWork{issueWork(iss, "design")}, failed.Failed)

	idRun := s.newIssueRun(idAgent, iss, "queued")
	queued := s.item(s.TokenA, idAgent)
	s.Equal("queued", queued.State)
	s.Empty(queued.Failed)

	s.transition(idRun, "queued", "failed")
	s.Len(s.item(s.TokenA, idAgent).Failed, 1, "only the latest run of the issue")
}

func (s *AgentFleetSuite) TestFailedIssueThatMovedOnIsIdle() {
	unassigned := s.newAgent("fleet failed unassigned", s.IdProjectA)
	iss, _ := s.failing(unassigned, s.IdProjectA, "fleet failed unassigned")
	s.assign(iss, s.MemberA.IdUser)
	closed := s.newAgent("fleet failed closed", s.IdProjectA)
	iss, _ = s.failing(closed, s.IdProjectA, "fleet failed closed")
	s.closeIssue(iss)

	s.Equal(idleItem(unassigned), s.item(s.TokenA, unassigned))
	s.Equal(idleItem(closed), s.item(s.TokenA, closed))
}

func (s *AgentFleetSuite) TestFailedRunOfAnIssueWithoutAStateIsFailed() {
	idAgent := s.newAgent("fleet failed stateless", s.IdProjectA)
	iss, _ := s.failing(idAgent, s.IdProjectA, "fleet failed stateless")
	s.exec("UPDATE issues.issue SET id_state = NULL WHERE id_issue = $1", iss.IdIssue)

	s.Equal("failed", s.item(s.TokenA, idAgent).State)
}

func (s *AgentFleetSuite) TestFailedReleaseNotesCountWhileTheReleaseIsADraft() {
	idAgent := s.newAgent("fleet failed notes", s.IdProjectA)
	idRelease := s.newRelease("fleet failed notes")
	s.newReleaseRun(idAgent, idRelease, "failed")

	failed := s.item(s.TokenA, idAgent)
	s.Equal("failed", failed.State)
	s.Equal([]model.AgentFleetWork{{IdProject: ptr(s.IdProjectA), IdRelease: &idRelease, ReleaseName: ptr("fleet failed notes")}}, failed.Failed)

	idRetry := s.newReleaseRun(idAgent, idRelease, "queued")
	s.Equal("queued", s.item(s.TokenA, idAgent).State)

	s.transition(idRetry, "queued", "failed")
	s.Len(s.item(s.TokenA, idAgent).Failed, 1)
	s.exec("UPDATE issues.release SET status = 'released' WHERE id_release = $1", idRelease)
	s.Equal(idleItem(idAgent), s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestQueueCountsTheRunsOfAllProjects() {
	idAgent := s.newAgent("fleet queue", s.IdProjectA, s.IdProjectB)
	s.executing(idAgent, s.IdProjectA, "fleet runs")
	s.newIssueRun(idAgent, s.newIssue(s.IdProjectA, idAgent, "fleet queued"), "queued")
	parked := s.newIssue(s.IdProjectA, idAgent, "fleet queued parked")
	s.newIssueRun(idAgent, parked, "queued")
	s.assign(parked, s.MemberA.IdUser)

	itemA := s.item(s.TokenA, idAgent)
	s.Equal("working", itemA.State)
	s.Equal(1, itemA.QueueCount)
	s.Equal(1, s.item(s.TokenB, idAgent).QueueCount)
}

func (s *AgentFleetSuite) TestRunBetweenTwoStagesIsQueued() {
	idAgent := s.newAgent("fleet between stages", s.IdProjectA)
	idRun := s.newIssueRun(idAgent, s.newIssue(s.IdProjectA, idAgent, "fleet between stages"), "in_progress")
	s.newTask(idRun, idAgent, "design", "completed")

	item := s.item(s.TokenA, idAgent)
	s.Equal("queued", item.State)
	s.Equal(1, item.QueueCount)
}

func (s *AgentFleetSuite) TestTimeAddsUpEveryFinishedAttempt() {
	idAgent := s.newAgent("fleet time", s.IdProjectA)
	idRun := s.newIssueRun(idAgent, s.newIssue(s.IdProjectA, idAgent, "fleet time"), "in_progress")
	start := time.Date(2026, 12, 28, 10, 0, 0, 0, time.UTC)
	for i, status := range []string{"failed", "cancelled", "completed"} {
		idTask := s.newTask(idRun, idAgent, []string{"brainstorming", "design", "implementation_plan"}[i], status)
		startedAt := start.Add(time.Duration(i) * time.Hour)
		s.exec("UPDATE agent.task SET started_at = $2, finished_at = $3 WHERE id_task = $1", idTask, startedAt, startedAt.Add(time.Minute))
	}
	idActive := s.newTask(idRun, idAgent, "implementation", "active")
	runningSince := start.Add(5 * time.Hour)
	s.exec("UPDATE agent.task SET started_at = $2 WHERE id_task = $1", idActive, runningSince)

	working := s.itemWithTimes(s.TokenA, idAgent).Working
	s.Require().NotNil(working)
	s.Equal(int64(3*60_000), working.ElapsedMs)
	s.Require().NotNil(working.RunningSince)
	s.True(runningSince.Equal(*working.RunningSince))
}

func (s *AgentFleetSuite) TestSilentRunIsStale() {
	idAgent := s.newAgent("fleet stale", s.IdProjectA)
	s.executing(idAgent, s.IdProjectA, "fleet stale")
	isStale := func(startedAgo string, heartbeatAgo *string) bool {
		s.exec(`UPDATE agent.task SET started_at = now() - $2::interval, last_heartbeat_at = now() - $3::interval
			WHERE id_user_agent = $1 AND status = 'active'`, idAgent, startedAgo, heartbeatAgo)
		return s.item(s.TokenA, idAgent).Working.IsStale
	}

	s.True(isStale("1 hour", ptr("6 minutes")))
	s.False(isStale("1 hour", ptr("4 minutes")))
	s.True(isStale("6 minutes", nil))
	s.False(isStale("4 minutes", nil))
}

func (s *AgentFleetSuite) TestOpenPullRequestNeedsAPersonOnlyWhenTheAgentHasNothingElse() {
	idAgent := s.newAgent("fleet pull request", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "fleet pull request")
	s.newTask(s.newIssueRun(idAgent, iss, "pr_open"), idAgent, "implementation", "completed")
	merge := []model.AgentFleetWork{waitingWork(iss, "implementation", "merge")}

	waiting := s.item(s.TokenA, idAgent)
	s.Equal("waiting", waiting.State)
	s.Equal(merge, waiting.Waiting)

	s.executing(idAgent, s.IdProjectA, "fleet next task")
	working := s.item(s.TokenA, idAgent)
	s.Equal("working", working.State)
	s.Equal(merge, working.Waiting)
}

func (s *AgentFleetSuite) TestOpenPullRequestOfAnIssueThatMovedOnIsIdle() {
	idAgent := s.newAgent("fleet pull request moved on", s.IdProjectA)
	parked := s.newIssue(s.IdProjectA, idAgent, "fleet pull request parked")
	s.newIssueRun(idAgent, parked, "pr_open")
	s.assign(parked, s.MemberA.IdUser)
	closed := s.newIssue(s.IdProjectA, idAgent, "fleet pull request closed issue")
	s.newIssueRun(idAgent, closed, "pr_open")
	s.closeIssue(closed)

	s.Equal(idleItem(idAgent), s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestPullRequestClosedWithoutAMergeNeedsAPerson() {
	idAgent := s.newAgent("fleet closed pull request", s.IdProjectA)
	iss, idRun := s.failing(idAgent, s.IdProjectA, "fleet closed pull request")
	s.transition(idRun, "failed", "pr_open")
	s.transition(idRun, "pr_open", "failed")
	closed := []model.AgentFleetWork{waitingWork(iss, "design", "pr_closed")}

	item := s.item(s.TokenA, idAgent)
	s.Equal("waiting", item.State)
	s.Equal(closed, item.Waiting)
	s.Empty(item.Failed)

	// Continue opens the run again and the poller closes it again.
	s.transition(idRun, "failed", "pr_open")
	s.transition(idRun, "pr_open", "failed")
	s.Equal(closed, s.item(s.TokenA, idAgent).Waiting)

	s.closeIssue(iss)
	s.Equal(idleItem(idAgent), s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestClosedPullRequestOfAnUnassignedIssueIsIdle() {
	idAgent := s.newAgent("fleet closed pull request parked", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "fleet closed pull request parked")
	s.transition(s.newIssueRun(idAgent, iss, "pr_open"), "pr_open", "failed")
	s.assign(iss, s.MemberA.IdUser)

	s.Equal(idleItem(idAgent), s.item(s.TokenA, idAgent))
}

func (s *AgentFleetSuite) TestClosedPullRequestHidesAnOlderFailedRun() {
	idAgent := s.newAgent("fleet older failed", s.IdProjectA)
	iss, _ := s.failing(idAgent, s.IdProjectA, "fleet older failed")
	s.transition(s.newIssueRun(idAgent, iss, "pr_open"), "pr_open", "failed")

	item := s.item(s.TokenA, idAgent)
	s.Equal("waiting", item.State)
	s.Empty(item.Failed)
}
