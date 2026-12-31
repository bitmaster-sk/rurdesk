package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

func (s *AgentConversationDispatchSuite) stopURL(conv *model.AgentConversation) string {
	return fmt.Sprintf("/api/private/agent/conversation/%d/stop", conv.IdConversation)
}

func (s *AgentConversationDispatchSuite) stop(conv *model.AgentConversation, idTask int64, token string) int {
	s.T().Helper()
	return s.status("POST", s.stopURL(conv), fmt.Sprintf(`{"idTask":%d}`, idTask), token)
}

// nextCancelled returns the idsTask of the next cancelled webhook the fake gateway receives.
func (s *AgentConversationDispatchSuite) nextCancelled() []int64 {
	s.T().Helper()
	select {
	case raw := <-s.Events:
		var event struct {
			Event   string `json:"event"`
			Payload struct {
				IdsTask []int64 `json:"idsTask"`
			} `json:"payload"`
		}
		s.Require().NoError(json.Unmarshal(raw, &event))
		s.Require().Equal("cancelled", event.Event, string(raw))
		return event.Payload.IdsTask
	case <-time.After(15 * time.Second):
		s.FailNow("the gateway never received a cancelled event")
		return nil
	}
}

func (s *AgentConversationDispatchSuite) taskStatus(idTask int64) string {
	s.T().Helper()
	task, err := injector.GetAgentTaskRepository().LoadById(context.Background(), idTask)
	s.Require().NoError(err)
	return task.Status
}

func (s *AgentConversationDispatchSuite) lastMessage(conv *model.AgentConversation) *model.AgentConversationMessage {
	s.T().Helper()
	messages := s.messages(conv)
	s.Require().NotEmpty(messages)
	return messages[len(messages)-1]
}

func (s *AgentConversationDispatchSuite) TestStop_EndsTurnWithCancelledMessage() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "think for a long time")
	idTask := event.Payload.IdTask

	s.Equal(http.StatusNoContent, s.stop(conv, idTask, s.OwnerToken))

	s.Equal(constants.TaskStatusCancelled, s.taskStatus(idTask))
	last := s.lastMessage(conv)
	s.Equal(constants.ConversationAuthorSystem, last.Author)
	s.Equal(constants.ConversationMessageCancelled, last.Kind)
	s.Equal(constants.ChatTurnStoppedBody, last.Body)
	s.Require().NotNil(last.IdTask)
	s.Equal(idTask, *last.IdTask)
	s.Equal(constants.PhaseAwaitingInput, s.chatRun(conv).Phase)
	s.Equal(http.StatusUnauthorized, s.status("GET", s.issuesURL(s.P1), "", event.Payload.RunToken),
		"the stopped turn's token never works again")
	s.Equal([]int64{idTask}, s.nextCancelled(), "the gateway stops only the stopped turn")
}

func (s *AgentConversationDispatchSuite) TestStop_OwnerWroteDuringTurn_QueuesNextTurn() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "first")
	s.post(conv, "never mind, do this instead")

	s.Equal(http.StatusNoContent, s.stop(conv, event.Payload.IdTask, s.OwnerToken))
	s.nextCancelled()

	s.Equal(constants.PhaseQueued, s.chatRun(conv).Phase)
	s.tick()
	next := s.nextEvent()
	s.Equal([]string{"first", "never mind, do this instead", constants.ChatTurnStoppedBody}, bodies(next.thread(s.T())))
}

func (s *AgentConversationDispatchSuite) TestStop_NewMessageAfterStop_StartsTurn() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "first")
	s.Equal(http.StatusNoContent, s.stop(conv, event.Payload.IdTask, s.OwnerToken))
	s.nextCancelled()

	next := s.startTurn(conv, "second")
	s.NotEqual(event.Payload.IdTask, next.Payload.IdTask)
	s.Equal(constants.PhaseInProgress, s.chatRun(conv).Phase)
}

func (s *AgentConversationDispatchSuite) TestStop_OlderTurn_ConflictAndNothingChanges() {
	conv := s.create(ptr(s.P1))
	first := s.startTurn(conv, "one")
	s.complete(first.Payload.IdTask, chatReplyBody, first.Payload.RunToken)
	second := s.startTurn(conv, "two")
	count := len(s.messages(conv))

	s.Equal(http.StatusConflict, s.stop(conv, first.Payload.IdTask, s.OwnerToken))

	s.Equal(constants.TaskStatusActive, s.taskStatus(second.Payload.IdTask))
	s.Len(s.messages(conv), count)
	s.Equal(constants.PhaseInProgress, s.chatRun(conv).Phase)
	s.requireNoEvent()
}

func (s *AgentConversationDispatchSuite) TestStop_NoActiveTurn_Conflict() {
	empty := s.create(ptr(s.P1))
	s.Equal(http.StatusConflict, s.stop(empty, 1, s.OwnerToken), "a conversation without a run is not answering")

	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "one")
	s.complete(event.Payload.IdTask, chatReplyBody, event.Payload.RunToken)
	s.Equal(http.StatusConflict, s.stop(conv, event.Payload.IdTask, s.OwnerToken))
	s.Equal(constants.TaskStatusCompleted, s.taskStatus(event.Payload.IdTask))
	s.requireNoEvent()
}

func (s *AgentConversationDispatchSuite) TestStop_OtherUser_NotFound() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "mine")

	s.Equal(http.StatusNotFound, s.stop(conv, event.Payload.IdTask, s.MemberToken))
	s.Equal(constants.TaskStatusActive, s.taskStatus(event.Payload.IdTask))
}

func (s *AgentConversationDispatchSuite) TestStop_WithoutIdTask_BadRequest() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "one")

	s.Equal(http.StatusBadRequest, s.status("POST", s.stopURL(conv), `{}`, s.OwnerToken))
	s.Equal(constants.TaskStatusActive, s.taskStatus(event.Payload.IdTask))
}

func (s *AgentConversationDispatchSuite) TestStop_RunTokenCannotStop() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "one")

	s.Equal(http.StatusForbidden, s.stop(conv, event.Payload.IdTask, event.Payload.RunToken))
	s.Equal(constants.TaskStatusActive, s.taskStatus(event.Payload.IdTask))
}

func (s *AgentConversationDispatchSuite) TestStop_LateCompletionIsIgnored() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "one")
	s.Equal(http.StatusNoContent, s.stop(conv, event.Payload.IdTask, s.OwnerToken))
	s.nextCancelled()
	count := len(s.messages(conv))

	s.complete(event.Payload.IdTask, chatReplyBody, s.AgentKey)
	s.complete(event.Payload.IdTask,
		`{"outcome":"errored","errorReason":"stage_not_submitted","errorDetail":"goose exited with code -1"}`, s.AgentKey)

	s.Len(s.messages(conv), count, "neither a late reply nor the kill's error adds a message")
	s.Equal(constants.ConversationMessageCancelled, s.lastMessage(conv).Kind)
	s.Equal(constants.TaskStatusCancelled, s.taskStatus(event.Payload.IdTask))
	s.Equal(constants.PhaseAwaitingInput, s.chatRun(conv).Phase)
}

func (s *AgentConversationDispatchSuite) TestStop_StoppedTurnIsNotRetryable() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "one")
	s.Equal(http.StatusNoContent, s.stop(conv, event.Payload.IdTask, s.OwnerToken))
	s.nextCancelled()

	err := s.Svc.Retry(context.Background(), s.Owner, conv.IdConversation)
	s.requireErr(err, "AGENT_CONVERSATION_NOT_RETRYABLE")
}

func (s *AgentConversationDispatchSuite) stopQueued(conv *model.AgentConversation, token string) int {
	s.T().Helper()
	return s.status("POST", s.stopURL(conv), `{"isQueued":true}`, token)
}

// answered lets the agent answer one message and returns the answer.
func (s *AgentConversationDispatchSuite) answered(conv *model.AgentConversation) *model.AgentConversationMessage {
	s.T().Helper()
	event := s.startTurn(conv, "what is the plan")
	s.complete(event.Payload.IdTask, chatReplyBody, event.Payload.RunToken)
	return s.answer(conv)
}

func (s *AgentConversationDispatchSuite) requireStoppedInQueue(conv *model.AgentConversation) {
	s.T().Helper()
	last := s.lastMessage(conv)
	s.Equal(constants.ConversationAuthorSystem, last.Author)
	s.Equal(constants.ConversationMessageCancelled, last.Kind)
	s.Nil(last.IdTask, "no turn ran")
	s.Equal(constants.PhaseAwaitingInput, s.chatRun(conv).Phase)
	s.tick()
	s.requireNoEvent()
	s.Equal(constants.PhaseAwaitingInput, s.chatRun(conv).Phase, "the run does not come back on its own")
}

func (s *AgentConversationDispatchSuite) TestStopQueued_EndsWaitingAndNextMessageGetsAnAnswer() {
	conv := s.create(ptr(s.P1))
	s.post(conv, "first")

	s.Equal(http.StatusNoContent, s.stopQueued(conv, s.OwnerToken))
	s.requireStoppedInQueue(conv)

	next := s.startTurn(conv, "second")
	s.Equal([]string{"first", constants.ChatTurnStoppedBody, "second"}, bodies(next.thread(s.T())))
}

func (s *AgentConversationDispatchSuite) TestStopQueued_AfterGatewayRestart_CancelsThePendingAttempt() {
	conv := s.create(ptr(s.P1))
	first := s.startTurn(conv, "survive a restart")
	s.recovered()
	pending := s.tasks(s.chatRun(conv).IdRun)
	s.Require().Len(pending, 2)

	s.Equal(http.StatusNoContent, s.stopQueued(conv, s.OwnerToken))

	for _, task := range s.tasks(s.chatRun(conv).IdRun) {
		if task.IdTask != first.Payload.IdTask {
			s.Equal(constants.TaskStatusCancelled, task.Status)
		}
	}
	s.requireStoppedInQueue(conv)
}

func (s *AgentConversationDispatchSuite) TestStopQueued_DropsTheTaskDraftRequest() {
	conv := s.create(ptr(s.P1))
	answer := s.answered(conv)
	s.Require().NoError(s.Svc.CreateTaskDraft(context.Background(), s.Owner, conv.IdConversation, answer.IdMessage))

	s.Equal(http.StatusNoContent, s.stopQueued(conv, s.OwnerToken))
	s.Nil(s.load(conv).TaskDraftRequest)
	s.requireStoppedInQueue(conv)

	next := s.startTurn(conv, "just answer")
	s.Equal(constants.ChatModeReply, next.Payload.ContextBundle.Chat.Mode)
}

func (s *AgentConversationDispatchSuite) TestStopQueued_StartedTurnOrIdleConversation_Conflict() {
	conv := s.create(ptr(s.P1))
	event := s.startTurn(conv, "one")
	s.Equal(http.StatusConflict, s.stopQueued(conv, s.OwnerToken))
	s.Equal(constants.TaskStatusActive, s.taskStatus(event.Payload.IdTask))

	s.complete(event.Payload.IdTask, chatReplyBody, event.Payload.RunToken)
	count := len(s.messages(conv))
	s.Equal(http.StatusConflict, s.stopQueued(conv, s.OwnerToken))
	s.Len(s.messages(conv), count)
}

func (s *AgentConversationDispatchSuite) TestStopQueued_OtherUserOrBothForms_Rejected() {
	conv := s.create(ptr(s.P1))
	s.post(conv, "mine")

	s.Equal(http.StatusNotFound, s.stopQueued(conv, s.MemberToken))
	s.Equal(http.StatusBadRequest, s.status("POST", s.stopURL(conv), `{"isQueued":true,"idTask":7}`, s.OwnerToken))
	s.Equal(http.StatusBadRequest, s.status("POST", s.stopURL(conv), `{"isQueued":false}`, s.OwnerToken))
	s.Equal(constants.PhaseQueued, s.chatRun(conv).Phase)
}

// The scheduler picks the run before it locks it, so a stop can come in between.
func (s *AgentConversationDispatchSuite) TestStopQueued_SchedulerHoldingTheRunCreatesNoTurn() {
	conv := s.create(ptr(s.P1))
	s.post(conv, "one")
	s.Equal(http.StatusNoContent, s.stopQueued(conv, s.OwnerToken))
	stopped := s.chatRun(conv)

	task, err := injector.GetRunKinds().For(stopped).NextTask(context.Background(), stopped, nil)

	s.Require().NoError(err)
	s.Nil(task)
	s.Empty(s.tasks(stopped.IdRun))
}
