package test

import (
	"context"
	"fmt"
	"net/http"

	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

const (
	chatModelOpus   = "anthropic/claude-opus"
	chatModelSonnet = "anthropic/claude-sonnet"
	chatModelLlama  = "ollama/llama3.3"
	chatModelGlm    = "openai/glm-5.3"
)

// offerModels makes the suite agent's gateway report models, with modelDefault as its default.
func (s *AgentConversationApiSuite) offerModels(modelDefault string, models ...string) {
	s.T().Helper()
	ctx := context.Background()
	gatewayRepo := injector.GetAgentGatewayRepository()
	s.Require().NoError(gatewayRepo.SetModels(ctx, s.Agent, model.GatewayRecoveredReq{Models: models, ModelDefault: modelDefault}))
	s.T().Cleanup(func() {
		s.Require().NoError(gatewayRepo.SetModels(ctx, s.Agent, model.GatewayRecoveredReq{Models: []string{}}))
	})
}

func (s *AgentConversationApiSuite) createWith(body string) *model.AgentConversation {
	s.T().Helper()
	conv := &model.AgentConversation{}
	s.call("POST", "/api/private/agent/conversation", body, s.OwnerToken, http.StatusOK, conv)
	return conv
}

func (s *AgentConversationApiSuite) putSettings(conv *model.AgentConversation, body string, want int) {
	s.T().Helper()
	s.call("PUT", s.url(conv.IdConversation, "/settings"), body, s.OwnerToken, want, nil)
}

func (s *AgentConversationApiSuite) settingsOf(conv *model.AgentConversation) *string {
	s.T().Helper()
	return s.detail(conv).Conversation.Model
}

// completeErrored ends the running turn so the agent is free again.
func (s *AgentConversationApiSuite) completeErrored(event *chatEvent) {
	s.T().Helper()
	s.call("POST", fmt.Sprintf("/api/private/agent/task/%d/complete", event.Payload.IdTask), chatErroredBody, s.AgentKey, http.StatusOK, nil)
}

func (s *AgentConversationApiSuite) TestCreate_ModelValidatedAgainstGateway() {
	s.offerModels(chatModelSonnet, chatModelOpus, chatModelSonnet, chatModelLlama)
	create := func(fields string) string {
		return fmt.Sprintf(`{"idUserAgent":%d,"idProject":%d,%s}`, s.Agent, s.P1, fields)
	}
	s.Equal("AGENT_MODEL_NOT_OFFERED", s.errCode("POST", "/api/private/agent/conversation",
		create(`"model":"anthropic/claude-haiku"`), s.OwnerToken, http.StatusUnprocessableEntity))
	s.Empty(s.list(""), "a refused create stores nothing")

	chosen := s.createWith(create(`"model":"anthropic/claude-opus"`))
	s.Equal(ptr(chatModelOpus), chosen.Model)

	defaults := s.createWith(create(`"model":""`))
	s.Nil(defaults.Model, "empty means the gateway default")

	llama := s.createWith(create(`"model":"ollama/llama3.3"`))
	s.Equal(ptr(chatModelLlama), llama.Model)

	detail := s.detail(chosen)
	s.Equal(ptr(chatModelOpus), detail.Conversation.Model)
	s.Equal([]string{chatModelOpus, chatModelSonnet, chatModelLlama}, detail.AgentModels.Models)
	s.Equal(ptr(chatModelSonnet), detail.AgentModels.ModelDefault)

	var agents []*model.AgentConversationAgent
	s.call("GET", fmt.Sprintf("/api/private/agent/conversation/agents?idProject=%d", s.P1), "", s.OwnerToken, http.StatusOK, &agents)
	s.Require().Len(agents, 1)
	s.Equal(s.Agent, agents[0].IdUser)
	s.Equal([]string{chatModelOpus, chatModelSonnet, chatModelLlama}, agents[0].Models)
	s.Equal(ptr(chatModelSonnet), agents[0].ModelDefault)
}

func (s *AgentConversationApiSuite) TestChangeSettings_RefusedWhileAnswering_AllowedWhenIdleOrQueued() {
	s.offerModels(chatModelSonnet, chatModelOpus, chatModelSonnet, chatModelLlama)
	conv := s.create(ptr(s.P1), s.OwnerToken)

	s.putSettings(conv, `{"model":"anthropic/claude-opus"}`, http.StatusNoContent)
	s.Equal(ptr(chatModelOpus), s.settingsOf(conv), "idle")

	s.post(conv, "where is the worktree removed?", s.OwnerToken)
	s.Equal("queued", s.detail(conv).AgentStatus.State)
	s.putSettings(conv, `{"model":"anthropic/claude-sonnet"}`, http.StatusNoContent)

	s.tick()
	turn := s.nextEvent("stage_execute")
	s.Equal(ptr(chatModelSonnet), turn.Payload.Model, "the queued turn runs with the model at dispatch")

	s.Equal("AGENT_CONVERSATION_BUSY", s.errCode("PUT", s.url(conv.IdConversation, "/settings"),
		`{"model":"anthropic/claude-opus"}`, s.OwnerToken, http.StatusConflict))
	s.putSettings(conv, `{"model":"anthropic/claude-sonnet"}`, http.StatusNoContent)
	s.Equal(ptr(chatModelSonnet), s.settingsOf(conv), "nothing changes while the agent answers")

	s.completeErrored(turn)
	s.putSettings(conv, `{"model":null}`, http.StatusNoContent)
	s.Nil(s.settingsOf(conv), "idle again after the turn")

	s.Equal("AGENT_MODEL_NOT_OFFERED", s.errCode("PUT", s.url(conv.IdConversation, "/settings"),
		`{"model":"anthropic/claude-haiku"}`, s.OwnerToken, http.StatusUnprocessableEntity))
	s.Equal("NOT_FOUND", s.errCode("PUT", s.url(conv.IdConversation, "/settings"), `{"model":null}`,
		s.OtherToken, http.StatusNotFound))
}

func (s *AgentConversationApiSuite) setAgentStageDefaults(stageDefaults map[string]model.AgentStageOptions) {
	s.T().Helper()
	ctx := context.Background()
	set := func(defaults map[string]model.AgentStageOptions) {
		_, err := s.App.Pool.Exec(ctx, "UPDATE agent.gateway SET stage_defaults = $2 WHERE id_user_agent = $1", s.Agent, defaults)
		s.Require().NoError(err)
	}
	set(stageDefaults)
	s.T().Cleanup(func() { set(map[string]model.AgentStageOptions{}) })
}

func (s *AgentConversationApiSuite) runTurn(conv *model.AgentConversation) (*chatEvent, *model.AgentTask) {
	s.T().Helper()
	s.post(conv, "how hard do you think?", s.OwnerToken)
	s.tick()
	turn := s.nextEvent("stage_execute")
	task, err := injector.GetAgentTaskRepository().LoadById(context.Background(), turn.Payload.IdTask)
	s.Require().NoError(err)
	s.completeErrored(turn)
	return turn, task
}

func (s *AgentConversationApiSuite) TestDispatch_SendsConversationModelAndEffort() {
	s.offerModels(chatModelGlm, chatModelGlm, chatModelOpus)
	s.setAgentStageDefaults(map[string]model.AgentStageOptions{"default": {Effort: ptr("max")}})

	chosen := s.createWith(fmt.Sprintf(`{"idUserAgent":%d,"idProject":%d,"model":"anthropic/claude-opus","effort":"high"}`, s.Agent, s.P1))
	s.Equal(ptr("high"), chosen.Effort)
	turn, task := s.runTurn(chosen)
	s.Equal(ptr(chatModelOpus), turn.Payload.Model)
	s.Equal(ptr("high"), turn.Payload.Effort)
	s.False(turn.Payload.IsEffortConfirmed, "the levels of this model are unknown")
	s.Equal(ptr(chatModelOpus), task.Model, "the turn records the model it ran on")
	s.Equal(ptr("high"), task.Effort)

	defaults := s.create(ptr(s.P1), s.OwnerToken)
	turn, task = s.runTurn(defaults)
	s.Equal(ptr(chatModelGlm), turn.Payload.Model, "the default model")
	s.Equal(ptr("max"), turn.Payload.Effort, "the agent default")
	s.True(turn.Payload.IsEffortConfirmed)
	s.Equal(ptr(chatModelGlm), task.Model, "the gateway default is recorded like an issue stage")
	s.Equal(ptr("max"), task.Effort)

	s.putSettings(defaults, `{"effort":"medium"}`, http.StatusNoContent)
	turn, task = s.runTurn(defaults)
	s.Nil(turn.Payload.Effort, "a level the model lacks is not sent and no other source is tried")
	s.Nil(task.Effort)
}

func (s *AgentConversationApiSuite) TestSettings_EffortIsReplacedLikeTheModel() {
	s.offerModels(chatModelGlm, chatModelGlm)
	conv := s.create(ptr(s.P1), s.OwnerToken)
	s.Nil(conv.Effort)

	s.putSettings(conv, `{"model":null,"effort":"low"}`, http.StatusNoContent)
	s.Equal(ptr("low"), s.detail(conv).Conversation.Effort)
	s.putSettings(conv, `{"model":null,"effort":"medium"}`, http.StatusNoContent)
	s.Equal(ptr("medium"), s.detail(conv).Conversation.Effort, "kept although the model lacks it")

	s.Equal("AGENT_EFFORT_UNKNOWN", s.errCode("PUT", s.url(conv.IdConversation, "/settings"), `{"effort":"xhigh"}`,
		s.OwnerToken, http.StatusUnprocessableEntity))
	s.Equal("AGENT_EFFORT_UNKNOWN", s.errCode("POST", "/api/private/agent/conversation",
		fmt.Sprintf(`{"idUserAgent":%d,"idProject":%d,"effort":"auto"}`, s.Agent, s.P1), s.OwnerToken, http.StatusUnprocessableEntity))

	s.post(conv, "hello", s.OwnerToken)
	s.putSettings(conv, `{"effort":"high"}`, http.StatusNoContent)
	s.tick()
	turn := s.nextEvent("stage_execute")
	s.Equal(ptr("high"), turn.Payload.Effort, "a queued turn takes the new effort")
	s.Equal("AGENT_CONVERSATION_BUSY", s.errCode("PUT", s.url(conv.IdConversation, "/settings"), `{"effort":"low"}`,
		s.OwnerToken, http.StatusConflict))
	s.putSettings(conv, `{"effort":"high"}`, http.StatusNoContent)
	s.completeErrored(turn)

	s.putSettings(conv, `{"model":null}`, http.StatusNoContent)
	s.Nil(s.detail(conv).Conversation.Effort, "a missing effort means the default")
}

func (s *AgentConversationApiSuite) TestAgentModels_TellTheEffortsAndTheDefault() {
	s.offerModels(chatModelGlm, chatModelGlm, "openai/gpt-4o", chatModelLlama)
	s.setAgentStageDefaults(map[string]model.AgentStageOptions{"default": {Effort: ptr("max")}, "chat": {Effort: ptr("low")}})
	conv := s.create(ptr(s.P1), s.OwnerToken)
	want := model.AgentChatChoices{
		AgentModelChoices: model.AgentModelChoices{Models: []string{chatModelGlm, "openai/gpt-4o", chatModelLlama}, ModelDefault: ptr(chatModelGlm)},
		AgentEffortChoices: model.AgentEffortChoices{
			EffortsByModel: map[string][]string{chatModelGlm: {"low", "high", "max"}, "openai/gpt-4o": {}},
		},
		EffortDefault: model.AgentEffortDefault{Effort: ptr("low"), Source: "agent"},
	}

	s.Equal(want, s.detail(conv).AgentModels)
	var agents []*model.AgentConversationAgent
	s.call("GET", fmt.Sprintf("/api/private/agent/conversation/agents?idProject=%d", s.P1), "", s.OwnerToken, http.StatusOK, &agents)
	s.Require().Len(agents, 1)
	s.Equal(want, agents[0].AgentChatChoices)
}

func (s *AgentConversationApiSuite) TestDispatch_SendsTheDefaultModelOfTheAgent() {
	s.offerModels(chatModelSonnet, chatModelSonnet, chatModelGlm)
	s.setModelOverride(ptr(chatModelGlm))
	conv := s.create(ptr(s.P1), s.OwnerToken)
	s.Equal(ptr(chatModelGlm), s.detail(conv).AgentModels.ModelDefault)

	turn, task := s.runTurn(conv)

	s.Equal(ptr(chatModelGlm), turn.Payload.Model, "the gateway would run its own default")
	s.Equal(ptr(chatModelGlm), task.Model)
}

func (s *AgentConversationApiSuite) setModelOverride(modelOverride *string) {
	s.T().Helper()
	set := func(modelOverride *string) {
		_, err := s.App.Pool.Exec(context.Background(), "UPDATE agent.gateway SET model_override = $2 WHERE id_user_agent = $1", s.Agent, modelOverride)
		s.Require().NoError(err)
	}
	set(modelOverride)
	s.T().Cleanup(func() { set(nil) })
}

func (s *AgentConversationApiSuite) TestDispatch_ReplacesAModelTheGatewayNoLongerOffers() {
	s.offerModels(chatModelSonnet, chatModelOpus, chatModelSonnet, chatModelLlama)
	conv := s.createWith(fmt.Sprintf(`{"idUserAgent":%d,"idProject":%d,"model":"anthropic/claude-opus"}`, s.Agent, s.P1))
	s.offerModels(chatModelLlama, chatModelLlama)

	s.post(conv, "still there?", s.OwnerToken)
	s.tick()
	turn := s.nextEvent("stage_execute")

	s.Equal(ptr(chatModelLlama), turn.Payload.Model, "a dropped model falls back to the default")
	s.Nil(turn.Payload.Effort)
	task, err := injector.GetAgentTaskRepository().LoadById(context.Background(), turn.Payload.IdTask)
	s.Require().NoError(err)
	s.Equal(ptr(chatModelLlama), task.Model)
	s.Nil(task.Effort)
}
