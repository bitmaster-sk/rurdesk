package test

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
)

// requireNoticeMatchesDetail checks that the notice carries what the conversation's detail returns.
func (s *AgentConversationDispatchSuite) requireNoticeMatchesDetail(conv *model.AgentConversation, notice *notify.Notice) {
	s.T().Helper()
	s.Equal([]int64{conv.IdUser}, notice.IdsUser, "a conversation is private to its owner")
	encoded, err := json.Marshal(notice.Payload)
	s.Require().NoError(err)
	var payload map[string]json.RawMessage
	s.Require().NoError(json.Unmarshal(encoded, &payload))
	detail, err := s.Svc.LoadDetail(context.Background(), s.Owner, conv.IdConversation)
	s.Require().NoError(err)
	for key, want := range map[string]any{
		"idConversation":   conv.IdConversation,
		"idReport":         detail.Conversation.IdReport,
		"idRun":            detail.Conversation.IdRun,
		"agentStatus":      detail.AgentStatus,
		"stats":            detail.Stats,
		"taskDraftRequest": detail.Conversation.TaskDraftRequest,
	} {
		wanted, err := json.Marshal(want)
		s.Require().NoError(err)
		s.Require().Contains(payload, key)
		s.JSONEq(string(wanted), string(payload[key]), key)
	}
}

func (s *AgentConversationDispatchSuite) onlyNotice(recorder *notifytest.Recorder, subject notify.NoticeSubject) *notify.Notice {
	s.T().Helper()
	notices := recorder.Notices()
	s.Require().Len(notices, 1)
	s.Require().Equal(subject, notices[0].Subject)
	return notices[0]
}

func (s *AgentConversationDispatchSuite) TestNotice_StartedTurnCarriesTheStateOfTheConversation() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "hello?")
	task, err := injector.GetAgentTaskRepository().LoadById(context.Background(), event.Payload.IdTask)
	s.Require().NoError(err)
	run := s.chatRun(conv)
	recorder := &notifytest.Recorder{}

	s.kindsWith(recorder).For(run).Started(context.Background(), &agent.Dispatch{Run: run, Task: task})

	s.requireNoticeMatchesDetail(conv, s.onlyNotice(recorder, notify.SubjectAgentConversationTurn))
}

func (s *AgentConversationDispatchSuite) TestNotice_AnswerCarriesTheStateOfTheConversation() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "hello?")
	recorder := &notifytest.Recorder{}

	s.Require().Equal(http.StatusOK, s.completeVia(s.controllerWith(recorder), event.Payload.IdTask, chatReplyBody))

	s.requireNoticeMatchesDetail(conv, s.onlyNotice(recorder, notify.SubjectAgentConversation))
}

func (s *AgentConversationDispatchSuite) TestNotice_TaskDraftClearsTheRequest() {
	conv := s.create(ptr(s.P1))
	answer := s.answered(conv)
	s.Require().NoError(s.Svc.CreateTaskDraft(context.Background(), s.Owner, conv.IdConversation, answer.IdMessage))
	s.tick()
	event := s.nextEvent()
	recorder := &notifytest.Recorder{}

	s.Require().Equal(http.StatusOK, s.completeVia(s.controllerWith(recorder), event.Payload.IdTask,
		`{"outcome":"output_submitted","messageKind":"task_draft","message":"Title\n\nBody"}`))

	s.Nil(s.load(conv).TaskDraftRequest)
	s.requireNoticeMatchesDetail(conv, s.onlyNotice(recorder, notify.SubjectAgentConversation))
}

func (s *AgentConversationDispatchSuite) TestNotice_StopOfAQueuedTurnCarriesTheState() {
	conv := s.create(ptr(s.P1))
	s.post(conv, "one")
	run := s.chatRun(conv)
	recorder := &notifytest.Recorder{}
	kind, isConversation := s.kindsWith(recorder).ForConversation(run)
	s.Require().True(isConversation)

	s.Require().NoError(kind.StopQueued(context.Background(), run))

	s.requireNoticeMatchesDetail(conv, s.onlyNotice(recorder, notify.SubjectAgentConversation))
}

func (s *AgentConversationDispatchSuite) TestNotice_TurnQueuedAgainAfterRestart() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "survive a restart")
	ctx := context.Background()
	failed, err := injector.GetAgentTaskRepository().FailActiveForAgent(ctx, s.Agent)
	s.Require().NoError(err)
	s.Require().Len(failed, 1)
	recorder := &notifytest.Recorder{}

	s.Require().NoError(agent.InterruptFailedTask(ctx, injector.GetAgentRunRepository(), injector.GetAgentTaskRepository(),
		s.kindsWith(recorder), failed[0], agent.InterruptGatewayRestart))

	notice := s.onlyNotice(recorder, notify.SubjectAgentConversationTurn)
	s.requireNoticeMatchesDetail(conv, notice)
	s.NotEqual(event.Payload.IdTask, notice.Payload.(*model.AgentConversationTurnNotice).IdTask)
	s.Equal(constants.AgentStateQueued, notice.Payload.(*model.AgentConversationTurnNotice).AgentStatus.State)
}

func (s *AgentConversationDispatchSuite) TestNotice_StatsAfterTheTurnGoToTheOwner() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "hello?")
	s.complete(event.Payload.IdTask, chatReplyBody, event.Payload.RunToken)
	recorder := &notifytest.Recorder{}
	ctrl := s.controllerWith(recorder)

	s.Require().Equal(http.StatusOK, s.gatewayCall(ctrl.TaskStats, event.Payload.IdTask, `{"tokensUsed":1234,"costUsd":0.5}`))

	notice := s.onlyNotice(recorder, notify.SubjectAgentStats)
	s.Equal([]int64{s.Owner.IdUser}, notice.IdsUser)
	stats := notice.Payload.(*model.AgentStatsNotice)
	s.Equal(s.chatRun(conv).IdRun, stats.IdRun)
	detail, err := s.Svc.LoadDetail(context.Background(), s.Owner, conv.IdConversation)
	s.Require().NoError(err)
	s.Equal(detail.Stats, stats.Stats)
	s.Equal(1234, stats.Stats.TotalTokensUsed)
}
