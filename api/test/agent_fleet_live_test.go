package test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
	"github.com/gorilla/websocket"
)

type liveFleet struct {
	s             *AgentFleetSuite
	recorder      *notifytest.Recorder
	fleetNotifier *agent.FleetNotifier
}

func (s *AgentFleetSuite) goLive(idsUser ...int64) *liveFleet {
	s.T().Helper()
	recorder := &notifytest.Recorder{}
	recorder.Connect(idsUser...)
	live := &liveFleet{s: s, recorder: recorder,
		fleetNotifier: agent.NewFleetNotifier(injector.GetFleetReader(), injector.GetAclService(), recorder)}
	for _, notice := range live.tick() {
		s.True(notice.IsFull)
	}
	s.Empty(live.tick(), "nothing changed")
	return live
}

func (l *liveFleet) tick() map[int64]model.AgentFleetNotice {
	l.s.T().Helper()
	l.s.Require().NoError(l.fleetNotifier.TickOnce(context.Background()))
	notices := map[int64]model.AgentFleetNotice{}
	for _, notice := range l.recorder.Drain() {
		notices[notice.IdUser] = notice.Payload.(model.AgentFleetNotice)
	}
	return notices
}

func (l *liveFleet) change(idUser int64) *model.AgentFleetItem {
	l.s.T().Helper()
	notice := l.tick()[idUser]
	l.s.False(notice.IsFull)
	l.s.Require().Len(notice.Agents, 1)
	return notice.Agents[0]
}

func (s *AgentFleetSuite) idAdmin() int64 {
	return idOfUser(s.T(), s.App, s.AdminToken, "test@test.sk")
}

func (s *AgentFleetSuite) idMemberB() int64 {
	return idOfUser(s.T(), s.App, s.AdminToken, "fleet-member-b@test.sk")
}

func (s *AgentFleetSuite) TestLiveFollowsTheWorkOfAnAgent() {
	idAgent := s.newAgent("fleet live", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "fleet live")
	live := s.goLive(s.MemberA.IdUser)

	idRun := s.newIssueRun(idAgent, iss, "queued")
	s.Equal("queued", live.change(s.MemberA.IdUser).State)

	idTask := s.newTask(idRun, idAgent, "design", "active")
	s.transition(idRun, "queued", "in_progress")
	s.Equal("working", live.change(s.MemberA.IdUser).State)

	s.exec("UPDATE agent.task SET started_at = now() - interval '6 minutes' WHERE id_task = $1", idTask)
	s.True(live.change(s.MemberA.IdUser).Working.IsStale)

	s.exec("UPDATE agent.task SET status = 'completed', finished_at = now() WHERE id_task = $1", idTask)
	s.transition(idRun, "in_progress", "awaiting_approval")
	s.Equal("waiting", live.change(s.MemberA.IdUser).State)

	s.transition(idRun, "awaiting_approval", "in_progress")
	s.Equal("queued", live.change(s.MemberA.IdUser).State)

	s.transition(idRun, "in_progress", "failed")
	s.Equal("failed", live.change(s.MemberA.IdUser).State)

	s.assign(iss, s.MemberA.IdUser)
	s.Equal("idle", live.change(s.MemberA.IdUser).State)
	s.Empty(live.tick())
}

func (s *AgentFleetSuite) TestLiveTellsOnlyWhoSeesTheAgentInTheRoster() {
	idProject := createProject(s.T(), s.App, s.AdminToken, "fleet-project-live")
	defer s.exec("DELETE FROM projects.project WHERE id_project = $1", idProject)
	idAgent := s.newAgent("fleet live foreign", idProject)
	s.addMember(idProject, s.MemberA.IdUser)
	idAdmin, idMemberB := s.idAdmin(), s.idMemberB()
	s.exec("DELETE FROM projects.project_user WHERE id_project = $1 AND id_user = $2", idProject, idAdmin)
	live := s.goLive(s.MemberA.IdUser, idMemberB, idAdmin)

	s.awaitingApproval(idAgent, idProject, "fleet live foreign")

	notices := live.tick()
	s.Require().Len(notices, 2)
	s.NotContains(notices, idMemberB)
	s.Equal(idAgent, notices[s.MemberA.IdUser].Agents[0].IdUserAgent)
	s.Equal(notices[s.MemberA.IdUser], notices[idAdmin])

	s.exec("DELETE FROM projects.project_user WHERE id_project = $1 AND id_user = $2", idProject, s.MemberA.IdUser)
	s.Equal(map[int64]model.AgentFleetNotice{
		s.MemberA.IdUser: {Agents: []*model.AgentFleetItem{}, IdsRemoved: []int64{idAgent}},
	}, live.tick())
	s.exec("DELETE FROM agent.task WHERE id_user_agent = $1", idAgent)
}

func (s *AgentFleetSuite) TestLiveShowsAChatOnlyToItsOwner() {
	idAgent := s.newAgent("fleet live chat", s.IdProjectA, s.IdProjectB)
	idRun := s.newChat(idAgent, ptr(s.IdProjectA), "in_progress")
	owned := s.chatWork(idRun, ptr(s.IdProjectA), "fleet live private")
	idAdmin, idMemberB := s.idAdmin(), s.idMemberB()
	live := s.goLive(s.MemberA.IdUser, idMemberB, idAdmin)

	idTask := s.newTask(idRun, idAgent, "chat", "active")

	notices := live.tick()
	s.Require().Len(notices, 3)
	working := notices[s.MemberA.IdUser].Agents[0].Working
	s.Require().NotNil(working)
	s.NotNil(working.RunningSince)
	working.RunningSince = nil
	s.Equal(owned, working)
	for _, idUser := range []int64{idMemberB, idAdmin} {
		s.Equal([]*model.AgentFleetItem{ptr(hiddenWorkItem(idAgent))}, notices[idUser].Agents)
	}

	s.exec("UPDATE agent.task SET status = 'completed', finished_at = now() WHERE id_task = $1", idTask)
	for _, notice := range live.tick() {
		s.Equal([]*model.AgentFleetItem{ptr(idleItem(idAgent))}, notice.Agents)
	}
}

func (s *AgentFleetSuite) TestReadingTheRosterMakesTheNextNoticeAWholeFleet() {
	idAgent := s.newAgent("fleet live socket", s.IdProjectA)
	server := httptest.NewServer(http.HandlerFunc(s.App.ServeHTTP))
	defer server.Close()
	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http")+"/api/private/ws",
		http.Header{"Authorization": {"Bearer " + s.TokenA}})
	s.Require().NoError(err)
	defer conn.Close()
	s.Require().Eventually(func() bool { return len(injector.GetNotifier().ConnectedUserIds()) == 1 },
		2*time.Second, 10*time.Millisecond)
	tick := func() { s.Require().NoError(injector.GetFleetNotifier().TickOnce(context.Background())) }
	next := func() (isFull bool, body string) {
		s.Require().NoError(conn.SetReadDeadline(time.Now().Add(2 * time.Second)))
		for {
			_, raw, err := conn.ReadMessage()
			s.Require().NoError(err)
			var notice struct {
				Subject string          `json:"subject"`
				Action  string          `json:"action"`
				Payload json.RawMessage `json:"payload"`
			}
			s.Require().NoError(json.Unmarshal(raw, &notice))
			if notice.Subject != "agent_fleet" {
				continue
			}
			s.Equal("u", notice.Action)
			var payload model.AgentFleetNotice
			s.Require().NoError(json.Unmarshal(notice.Payload, &payload))
			return payload.IsFull, string(raw)
		}
	}

	tick()
	isFull, body := next()
	s.True(isFull)
	s.Contains(body, `"idsRemoved":[]`)

	s.awaitingApproval(idAgent, s.IdProjectA, "fleet live socket")
	tick()
	isFull, body = next()
	s.False(isFull)
	s.Contains(body, `"idsRemoved":[]`)

	s.fleet(s.TokenA)
	tick()
	isFull, _ = next()
	s.True(isFull)
}
