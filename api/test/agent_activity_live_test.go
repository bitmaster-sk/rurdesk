package test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/rs/zerolog"
	"github.com/rs/zerolog/log"
)

type liveActivity struct {
	s        *AgentFleetSuite
	recorder *notifytest.Recorder
	runs     *repository.AgentRunRepository
}

func (s *AgentFleetSuite) activityLive(idsUser ...int64) *liveActivity {
	recorder := &notifytest.Recorder{}
	recorder.Connect(idsUser...)
	notifier := agent.NewActivityNotifier(injector.GetActivityReader(), injector.GetAclService(), recorder)
	return &liveActivity{s: s, recorder: recorder,
		runs: repository.NewAgentRunRepository(s.App.Pool, nil).WithAgentRunEventListener(notifier)}
}

// next returns the only notice since the last call and who got it.
func (l *liveActivity) next() (*model.AgentActivityItem, []int64) {
	l.s.T().Helper()
	notices := l.recorder.Drain()
	l.s.Require().Len(notices, 1)
	l.s.Equal("agent_activity", string(notices[0].Subject))
	l.s.Equal("c", string(notices[0].Action))
	return notices[0].Payload.(*model.AgentActivityItem), notices[0].IdsUser
}

func (l *liveActivity) transition(idRun int64, from, to, actorType string, idUser *int64, reason string) {
	l.s.T().Helper()
	_, err := l.runs.TransitionPhase(context.Background(), idRun, from, to, actorType, idUser, reason)
	l.s.Require().NoError(err)
}

func (s *AgentFleetSuite) TestActivityNoticeTellsMembersAboutEveryPhaseWrite() {
	ctx := context.Background()
	idAgent := s.newAgent("activity live", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "activity live")
	idRun := s.newIssueRun(idAgent, iss, "queued")
	s.newTask(idRun, idAgent, "implementation", "active")
	idAdmin := s.idAdmin()
	var idGitIntegration int64
	s.Require().NoError(s.App.Pool.QueryRow(ctx, `
		INSERT INTO projects.git_integration (id_project, name, host_type, base_url, repo_path, access_token_enc, token_nonce)
		VALUES ($1, 'activity', 'github', 'https://example.test', 'org/activity', '\x00', '\x00')
		RETURNING id_git_integration`, s.IdProjectA).Scan(&idGitIntegration))
	defer s.exec("DELETE FROM projects.git_integration WHERE id_git_integration = $1", idGitIntegration)
	live := s.activityLive(s.MemberA.IdUser, s.idMemberB(), idAdmin)
	expect := func(wantType string) {
		s.T().Helper()
		item, idsUser := live.next()
		s.Equal(wantType, item.Type)
		s.ElementsMatch([]int64{s.MemberA.IdUser, idAdmin}, idsUser)
		listed := s.activityOf(s.TokenA, idAgent)
		noticed, err := json.Marshal(item)
		s.Require().NoError(err)
		first, err := json.Marshal(listed[0])
		s.Require().NoError(err)
		s.JSONEq(string(first), string(noticed))
	}

	live.transition(idRun, "queued", "in_progress", "system", nil, "dispatch stage implementation")
	expect("started")
	_, err := live.runs.SetPrInfo(ctx, idRun, model.SetRunPrReq{
		PrUrl: "http://git/pr/1", PrId: "1", PrHostType: "github", BranchName: "b", IdGitIntegration: idGitIntegration,
	})
	s.Require().NoError(err)
	expect("pr_ready")
	live.transition(idRun, "pr_open", "failed", "system", nil, "PR closed without merge")
	expect("pr_closed")
	_, err = live.runs.ReconcileToPhase(ctx, idRun, "failed", "awaiting_approval", "agent", "complete_stage:reconcile:output_submitted")
	s.Require().NoError(err)
	expect("waiting_approval")
	live.transition(idRun, "awaiting_approval", "failed", "system", nil, "")
	expect("failed")
	live.transition(idRun, "failed", "queued", "user", &s.MemberA.IdUser, "continue")
	expect("queued")
	before := s.activityOf(s.TokenA, idAgent)[0]
	s.exec("INSERT INTO agent.task (id_run, id_user_agent, stage, attempt_no) VALUES ($1, $2, 'implementation', 2)", idRun, idAgent)
	live.transition(idRun, "queued", "in_progress", "system", nil, "dispatch stage implementation")
	expect("started")
	s.Equal(before, s.activityOf(s.TokenA, idAgent)[1])
}

func (s *AgentFleetSuite) TestActivityNoticeWaitsForTheCommit() {
	ctx := context.Background()
	idAgent := s.newAgent("activity commit", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "activity commit")
	idRun := s.newIssueRun(idAgent, iss, "queued")
	live := s.activityLive(s.MemberA.IdUser)

	start := func(ctx context.Context) error {
		_, err := live.runs.TransitionPhase(ctx, idRun, "queued", "in_progress", "system", nil, "")
		s.Empty(live.recorder.Notices(), "not committed yet")
		return err
	}
	errAbort := errors.New("abort")
	s.ErrorIs(extctx.RunInTx(ctx, s.App.Pool, func(ctx context.Context) error {
		s.Require().NoError(start(ctx))
		return errAbort
	}), errAbort)
	s.Empty(live.recorder.Drain())

	_, err := live.runs.TransitionPhase(ctx, idRun, "awaiting_approval", "in_progress", "system", nil, "")
	s.ErrorIs(err, repository.ErrPhaseMismatch)
	s.Empty(live.recorder.Drain())

	s.Require().NoError(extctx.RunInTx(ctx, s.App.Pool, start))
	item, idsUser := live.next()
	s.Equal("started", item.Type)
	s.Equal([]int64{s.MemberA.IdUser}, idsUser)
}

func (s *AgentFleetSuite) TestActivityNoticeSkipsChats() {
	idAgent := s.newAgent("activity live chat", s.IdProjectA)
	idRun := s.newChat(idAgent, ptr(s.IdProjectA), "queued")
	live := s.activityLive(s.MemberA.IdUser, s.idAdmin())

	live.transition(idRun, "queued", "in_progress", "system", nil, "")

	s.Empty(live.recorder.Drain())
}

func (s *AgentFleetSuite) TestActivityNoticeSkipsTheRunOfADeletedRelease() {
	idAgent := s.newAgent("activity release", s.IdProjectA)
	idRelease := s.newRelease("activity deleted")
	idRun := s.newReleaseRun(idAgent, idRelease, "in_progress")
	s.newTask(idRun, idAgent, "release_notes", "active")
	live := s.activityLive(s.MemberA.IdUser, s.idAdmin())
	releases := service.NewReleaseService(service.ReleaseServiceDeps{
		Pool: s.App.Pool, ReleaseRepo: injector.GetReleaseRepository(), TagRepo: injector.GetTagRepository(),
		IssueRepo: injector.GetIssueRepository(), UserRepo: injector.GetUserRepository(),
		AgentRunRepo: live.runs, AgentTaskRepo: injector.GetAgentTaskRepository(),
		AgentGwRepo: injector.GetAgentGatewayRepository(), StagePlan: injector.GetAgentStagePlanService(),
		ProjectSkillService: injector.GetProjectSkillService(), AgentTaskConfig: injector.GetAgentTaskConfigService(),
		Acl: injector.GetAclService(), HistorySvc: injector.GetIssueHistoryService(),
	})
	var logged bytes.Buffer
	previous := log.Logger
	log.Logger = zerolog.New(&logged)
	defer func() { log.Logger = previous }()

	_, err := releases.Delete(context.Background(), *s.MemberA, s.IdProjectA, idRelease, model.DeleteReleaseReq{})

	s.Require().NoError(err)
	s.Empty(live.recorder.Drain())
	s.NotContains(logged.String(), "agent activity notice failed")
}
