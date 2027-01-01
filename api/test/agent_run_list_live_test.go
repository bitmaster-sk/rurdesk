package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/gorilla/websocket"
)

type liveRuns struct {
	s        *AgentFleetSuite
	recorder *notifytest.Recorder
	notifier *agent.RunListNotifier
	write    *runWriters
}

// runsLive has repositories that report to a notifier of its own, with the users connected.
func (s *AgentFleetSuite) runsLive(idsUser ...int64) *liveRuns {
	recorder := &notifytest.Recorder{}
	recorder.Connect(idsUser...)
	notifier := agent.NewRunListNotifier(injector.GetRunListReader(), injector.GetAclService(), recorder)
	return &liveRuns{s: s, recorder: recorder, notifier: notifier, write: s.runWritersTo(notifier)}
}

// next returns what each user got for the changes since the last call.
func (l *liveRuns) next() map[int64]model.AgentRunListNotice {
	l.s.T().Helper()
	l.s.Require().NoError(l.notifier.SendChanges(context.Background()))
	byUser := map[int64]model.AgentRunListNotice{}
	for _, notice := range l.recorder.Drain() {
		l.s.Equal("agent_run_list", string(notice.Subject))
		l.s.NotContains(byUser, notice.IdUser)
		byUser[notice.IdUser] = notice.Payload.(model.AgentRunListNotice)
	}
	return byUser
}

func (s *AgentFleetSuite) asJSON(value any) string {
	s.T().Helper()
	encoded, err := json.Marshal(value)
	s.Require().NoError(err)
	return string(encoded)
}

func (s *AgentFleetSuite) TestRunListNoticeEqualsTheListedRow() {
	ctx := context.Background()
	idAgent := s.newAgent("runs live", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "runs live")
	idRun := s.newIssueRun(idAgent, iss, "queued")
	idAdmin := s.idAdmin()
	live := s.runsLive(s.MemberA.IdUser, s.idMemberB(), idAdmin)
	expect := func(query string) {
		s.T().Helper()
		got := live.next()
		s.Len(got, 2, "the member of the project and the admin")
		s.Require().Contains(got, s.MemberA.IdUser)
		s.Contains(got, idAdmin)
		s.Empty(got[s.MemberA.IdUser].IdsRemoved)
		listed := s.runPage(s.TokenA, query).Items
		s.JSONEq(s.asJSON(listed), s.asJSON(got[s.MemberA.IdUser].Runs))
	}
	active := "view=active&idUserAgent=" + s.asJSON(idAgent)

	_, err := live.write.runs.TransitionPhase(ctx, idRun, "queued", "in_progress", "system", nil, "")
	s.Require().NoError(err)
	task, err := live.write.tasks.Insert(ctx, idRun, idAgent, "design", 1)
	s.Require().NoError(err)
	_, err = live.write.tasks.TransitionStatus(ctx, task.IdTask, "pending", "active")
	s.Require().NoError(err)
	expect(active)

	issues, err := live.write.issues.LoadIssuesByIds(ctx, &model.LoadIssuesFilter{IdsIssue: []int64{iss.IdIssue}})
	s.Require().NoError(err)
	issues[0].Title = "runs live renamed"
	_, err = live.write.issues.UpdateIssue(ctx, issues[0])
	s.Require().NoError(err)
	expect(active)

	_, err = live.write.tasks.TransitionStatus(ctx, task.IdTask, "active", "completed")
	s.Require().NoError(err)
	_, err = live.write.runs.TransitionPhase(ctx, idRun, "in_progress", "done", "system", nil, "")
	s.Require().NoError(err)
	expect("view=finished&idUserAgent=" + s.asJSON(idAgent))
}

func (s *AgentFleetSuite) TestRunListNoticeRemovesTheRunsOfADeletedIssue() {
	idAgent := s.newAgent("runs live delete", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "runs live delete")
	idRun := s.newIssueRun(idAgent, iss, "queued")
	live := s.runsLive(s.MemberA.IdUser, s.idMemberB())

	s.Require().NoError(live.write.issues.DeleteIssue(context.Background(), s.IdProjectA, iss.IdIssuePublic))

	s.Equal(map[int64]model.AgentRunListNotice{
		s.MemberA.IdUser: {Runs: []*model.AgentRunListItem{}, IdsRemoved: []int64{idRun}},
	}, live.next())
}

func (s *AgentFleetSuite) TestRunListNoticeOfAReportRunGoesOnlyToItsOwner() {
	ctx := context.Background()
	idAuthor := idOfNewUser(s, "fleet-live-author@test.sk")
	s.addMember(s.IdProjectA, idAuthor)
	idAgent := s.newAgent("runs live report", s.IdProjectA)
	idRun, idReport := s.newReportRun(idAgent, s.IdProjectA, idAuthor, true, "in_progress")
	s.newTask(idRun, idAgent, "report", "active")
	live := s.runsLive(s.MemberA.IdUser, idAuthor, s.idAdmin())
	next := func() model.AgentRunListNotice {
		s.T().Helper()
		got := live.next()
		s.Len(got, 1)
		s.Require().Contains(got, s.MemberA.IdUser)
		return got[s.MemberA.IdUser]
	}

	_, err := live.write.reports.UpdateReport(ctx, idReport, idAuthor, &model.EditReportReq{Name: ptr("live report")})
	s.Require().NoError(err)
	s.Contains(s.asJSON(next().Runs), "live report")

	_, err = live.write.reports.UpdateReport(ctx, idReport, idAuthor, &model.EditReportReq{IsShared: ptr(false)})
	s.Require().NoError(err)
	unshared := next()
	s.Equal([]int64{idRun}, idsOfRuns(unshared.Runs))
	s.NotContains(s.asJSON(unshared.Runs), "live report")

	_, err = live.write.conversations.DeleteConversationsOfReport(ctx, idReport)
	s.Require().NoError(err)
	s.Equal([]int64{idRun}, next().IdsRemoved)
}

func (s *AgentFleetSuite) TestRunListNoticeOfAChatFollowsItsTurns() {
	ctx := context.Background()
	idAgent := s.newAgent("runs live chat", s.IdProjectA)
	idChat := s.newChat(idAgent, nil, "in_progress")
	live := s.runsLive(s.MemberA.IdUser, s.idAdmin())
	expect := func(query string) {
		s.T().Helper()
		got := live.next()
		s.Len(got, 1)
		s.Empty(got[s.MemberA.IdUser].IdsRemoved)
		listed := s.runPage(s.TokenA, query+"&idUserAgent="+s.asJSON(idAgent)).Items
		s.Equal([]int64{idChat}, idsOfRuns(listed))
		s.JSONEq(s.asJSON(listed), s.asJSON(got[s.MemberA.IdUser].Runs))
	}

	_, err := live.write.runs.TransitionPhase(ctx, idChat, "in_progress", "awaiting_input", "agent", nil, "")
	s.Require().NoError(err)
	expect("view=finished&state=answered")

	_, err = live.write.runs.TransitionPhase(ctx, idChat, "awaiting_input", "queued", "user", nil, "")
	s.Require().NoError(err)
	expect("view=active&state=queued")
	_, err = live.write.runs.TransitionPhase(ctx, idChat, "queued", "awaiting_input", "user", nil, "")
	s.Require().NoError(err)
	expect("view=finished&state=answered")

	_, err = live.write.runs.TransitionPhase(ctx, idChat, "awaiting_input", "cancelled", "system", nil, "")
	s.Require().NoError(err)
	got := live.next()
	s.Len(got, 1)
	s.Require().Len(got[s.MemberA.IdUser].Runs, 1)
	s.True(got[s.MemberA.IdUser].Runs[0].IsFinished)
}

func (s *AgentFleetSuite) TestRunListChangeOfAStateReadsOnlyUnfinishedRuns() {
	ctx := context.Background()
	idAgent := s.newAgent("runs live state", s.IdProjectA)
	states, err := injector.GetStateRepository().LoadStates(ctx, []int64{s.IdProjectA})
	s.Require().NoError(err)
	idsRun := []int64{}
	for _, phase := range []string{"queued", "done"} {
		iss := s.newIssue(s.IdProjectA, idAgent, "runs live state "+phase)
		s.exec("UPDATE issues.issue SET id_state = $2 WHERE id_issue = $1", iss.IdIssue, states[0].IdState)
		idsRun = append(idsRun, s.newIssueRun(idAgent, iss, phase))
	}

	rows, err := injector.GetAgentRunListRepository().LoadChangedRuns(ctx, repository.AgentRunChange{IdsState: []int64{states[0].IdState}})

	s.Require().NoError(err)
	found := []int64{}
	for _, row := range rows {
		found = append(found, row.IdRun)
	}
	s.Contains(found, idsRun[0])
	s.NotContains(found, idsRun[1])
}

func (s *AgentFleetSuite) TestRunListNoticeRemovesTheRunsOfALostProject() {
	ctx := context.Background()
	idProject := createProject(s.T(), s.App, s.AdminToken, "fleet-project-runs-lost")
	defer s.exec("DELETE FROM projects.project WHERE id_project = $1", idProject)
	idAgent := s.newAgent("runs live lost")
	idRun := s.newIssueRunIn(idAgent, idProject, "queued", "runs live lost")
	idMember, idMemberB := s.MemberA.IdUser, s.idMemberB()
	s.addMember(idProject, idMember)
	s.addMember(idProject, idMemberB)
	idTeam := s.newTeam("runs live lost", []int64{idMember}, []int64{idProject})
	defer s.exec("DELETE FROM users.team WHERE id_team = $1", idTeam)
	live := s.runsLive(idMember, idMemberB, s.idAdmin())
	removed := model.AgentRunListNotice{Runs: []*model.AgentRunListItem{}, IdsRemoved: []int64{idRun}}

	s.Require().NoError(live.write.projects.DeleteProjectUser(ctx, idProject, idMember))
	s.Empty(live.next(), "the team still sees the project")
	s.Require().NoError(live.write.teams.DeleteUserFromTeam(ctx, idMember, idTeam))
	s.Equal(map[int64]model.AgentRunListNotice{idMember: removed}, live.next())

	s.Require().NoError(live.write.projects.DeleteProject(ctx, idProject))
	s.Equal(map[int64]model.AgentRunListNotice{idMemberB: removed, s.idAdmin(): removed}, live.next())
}

func (s *AgentFleetSuite) TestDeletedProjectReachesAnOpenConnection() {
	idProject := createProject(s.T(), s.App, s.AdminToken, "fleet-project-runs-socket")
	idRun := s.newIssueRunIn(s.newAgent("runs live socket"), idProject, "queued", "runs live socket")
	s.addMember(idProject, s.MemberA.IdUser)
	server := httptest.NewServer(s.App)
	defer server.Close()
	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http")+"/api/private/ws",
		http.Header{"Authorization": {"Bearer " + s.TokenA}})
	s.Require().NoError(err)
	defer conn.Close()
	s.Require().Eventually(func() bool {
		return slices.Contains(injector.GetNotifier().ConnectedUserIds(), s.MemberA.IdUser)
	}, 5*time.Second, 10*time.Millisecond)

	res := Request(s.T(), s.App, "DELETE", fmt.Sprintf("/api/private/project/%d", idProject), "", s.AdminToken)
	s.Require().Equal(http.StatusOK, res.StatusCode, readBody(s.T(), res))
	s.Require().NoError(injector.GetRunListNotifier().SendChanges(context.Background()))

	s.Require().NoError(conn.SetReadDeadline(time.Now().Add(5 * time.Second)))
	for {
		_, raw, err := conn.ReadMessage()
		s.Require().NoError(err, "the notice did not come")
		var notice struct {
			Subject string                   `json:"subject"`
			Payload model.AgentRunListNotice `json:"payload"`
		}
		if json.Unmarshal(raw, &notice) == nil && notice.Subject == "agent_run_list" && slices.Contains(notice.Payload.IdsRemoved, idRun) {
			return
		}
	}
}
