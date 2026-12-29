package service

import (
	"context"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBuildAgentTaskConfig(t *testing.T) {
	taskConfigService := NewAgentTaskConfigService(NewAppSettingsService(nil), nil, nil)
	modelDefault := "openai/kimi"
	agentDesignTurns := 120
	gatewayLimit := 300
	gateway := &model.AgentGateway{
		Models: []string{"openai/kimi", "ollama/qwen3:8b"}, ModelDefault: &modelDefault,
		StageDefaults: map[string]model.AgentStageOptions{constants.StageDesign: {MaxTurns: &agentDesignTurns}},
	}
	plan := model.AgentStagePlan{
		Model: "ollama/qwen3:8b",
		Stages: []model.AgentStagePlanEntry{
			{Name: constants.StageDesign, Model: "openai/kimi", MaxTurns: 40},
			{Name: constants.StageBrainstorming},
			{Name: constants.StageImplementation, Model: "anthropic/opus"},
		},
	}

	tests := []struct {
		name         string
		plan         model.AgentStagePlan
		stage        string
		gateway      *model.AgentGateway
		wantModel    *string
		wantTurns    int
		wantFallback *string
	}{
		{"the stage choice wins", plan, constants.StageDesign, gateway, stringPtr("openai/kimi"), 40, nil},
		{"the run choice covers a stage without one", plan, constants.StageBrainstorming, gateway, stringPtr("ollama/qwen3:8b"), 250, nil},
		{"a model the gateway dropped falls back to its default", plan, constants.StageImplementation, gateway, stringPtr("openai/kimi"), 500, stringPtr("anthropic/opus")},
		{"no choice runs the gateway default", model.AgentStagePlan{}, constants.StageDesign, gateway, stringPtr("openai/kimi"), 120, nil},
		{"each stage has its own default turn limit", model.AgentStagePlan{}, constants.StageReleaseNotes, gateway, stringPtr("openai/kimi"), 250, nil},
		{"an agent that never reported leaves the model to the gateway", plan, constants.StageDesign, &model.AgentGateway{}, nil, 40, nil},
		{"turns are capped at the gateway limit", plan, constants.StageImplementation, &model.AgentGateway{MaxTurnsLimit: &gatewayLimit}, nil, 300, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			taskConfig := taskConfigService.BuildAgentTaskConfig(tt.plan, tt.stage, tt.gateway, model.AgentEffortChoices{})

			assert.Equal(t, tt.wantModel, taskConfig.Model)
			assert.Equal(t, tt.wantTurns, taskConfig.MaxTurns)
			assert.Equal(t, tt.wantFallback, taskConfig.FallbackFrom)
		})
	}
}

func TestBuildAgentTaskConfigEffort(t *testing.T) {
	taskConfigService := NewAgentTaskConfigService(NewAppSettingsService(nil), nil, nil)
	modelDefault := "openai/kimi"
	agentBrainstormingEffort := constants.EffortHigh
	gateway := &model.AgentGateway{
		Models: []string{"openai/kimi", "openai/gpt-4o"}, ModelDefault: &modelDefault,
		StageDefaults: map[string]model.AgentStageOptions{constants.StageBrainstorming: {Effort: &agentBrainstormingEffort}},
	}
	efforts := model.AgentEffortChoices{EffortsByModel: map[string][]string{"openai/gpt-4o": {}}}

	tests := []struct {
		name       string
		plan       model.AgentStagePlan
		stage      string
		gateway    *model.AgentGateway
		wantEffort *string
	}{
		{"the stage choice wins", model.AgentStagePlan{Effort: "low", Stages: []model.AgentStagePlanEntry{{Name: constants.StageDesign, Effort: "max"}}}, constants.StageDesign, gateway, stringPtr("max")},
		{"the run choice covers a stage without one", model.AgentStagePlan{Effort: "low"}, constants.StageImplementation, gateway, stringPtr("low")},
		{"a stage takes the agent default", model.AgentStagePlan{}, constants.StageBrainstorming, gateway, stringPtr("high")},
		{"the agent default of one stage does not reach another", model.AgentStagePlan{}, constants.StageDesign, gateway, nil},
		{"no default anywhere leaves it to the model", model.AgentStagePlan{}, constants.StageDesign, &model.AgentGateway{Models: []string{"openai/kimi"}}, nil},
		{"a model without thinking gets no effort", model.AgentStagePlan{Model: "openai/gpt-4o", Effort: "max"}, constants.StageDesign, gateway, nil},
		{"an agent that never reported models still gets the effort", model.AgentStagePlan{}, constants.StageBrainstorming, &model.AgentGateway{StageDefaults: gateway.StageDefaults}, stringPtr("high")},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			taskConfig := taskConfigService.BuildAgentTaskConfig(tt.plan, tt.stage, tt.gateway, efforts)

			assert.Equal(t, tt.wantEffort, taskConfig.Effort)
		})
	}
}

func TestGetStageDefaultsNamesTheSource(t *testing.T) {
	store := &fakeStore{data: map[string]string{
		constants.SettingAgentMaxTurns(constants.StageReleaseNotes): "60",
	}}
	settings := NewAppSettingsService(store)
	require.NoError(t, settings.Load(context.Background()))
	taskConfigService := NewAgentTaskConfigService(settings, nil, nil)
	agentEffort := constants.EffortMax
	agentTurns := 700
	gatewayLimit := 600
	gateway := &model.AgentGateway{
		MaxTurnsLimit: &gatewayLimit,
		StageDefaults: map[string]model.AgentStageOptions{constants.StageImplementation: {MaxTurns: &agentTurns, Effort: &agentEffort}},
	}

	defaults := taskConfigService.GetStageDefaults(gateway)

	assert.Len(t, defaults, len(constants.SkillStages))
	assert.Equal(t, model.AgentStageDefault{MaxTurns: 250, Effort: model.AgentEffortDefault{Source: constants.EffortSourceModel}}, defaults[constants.StageDesign])
	assert.Equal(t, model.AgentStageDefault{MaxTurns: 600, Effort: model.AgentEffortDefault{Effort: stringPtr("max"), Source: constants.EffortSourceAgent}}, defaults[constants.StageImplementation])
	assert.Equal(t, model.AgentStageDefault{MaxTurns: 60, Effort: model.AgentEffortDefault{Source: constants.EffortSourceModel}}, defaults[constants.StageReleaseNotes])
}

func TestResolveEffort(t *testing.T) {
	efforts := model.AgentEffortChoices{
		EffortsByModel: map[string][]string{"openai/glm": {"low", "high", "max"}, "openai/kimi-toggle": {}},
	}
	tests := []struct {
		name          string
		model         *string
		effort        *string
		want          *string
		wantConfirmed bool
	}{
		{"a level the model has is sent", stringPtr("openai/glm"), stringPtr("high"), stringPtr("high"), true},
		{"a level the model lacks is left to the model", stringPtr("openai/glm"), stringPtr("medium"), nil, false},
		{"a model without levels gets none", stringPtr("openai/kimi-toggle"), stringPtr("high"), nil, false},
		{"a model with unknown levels gets the effort unconfirmed", stringPtr("openai/new"), stringPtr("medium"), stringPtr("medium"), false},
		{"no effort stays no effort", stringPtr("openai/glm"), nil, nil, false},
		{"an unknown model gets the effort unconfirmed", nil, stringPtr("low"), stringPtr("low"), false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			effort, isConfirmed := ResolveEffort(efforts, tt.model, tt.effort)

			assert.Equal(t, tt.want, effort)
			assert.Equal(t, tt.wantConfirmed, isConfirmed)
		})
	}
}

func TestBuildAgentTaskConfigDoesNotTryTheNextSourceForAMissingLevel(t *testing.T) {
	taskConfigService := NewAgentTaskConfigService(NewAppSettingsService(nil), nil, nil)
	modelDefault, agentEffort := "openai/glm", constants.EffortHigh
	gateway := &model.AgentGateway{
		Models: []string{"openai/glm"}, ModelDefault: &modelDefault,
		StageDefaults: map[string]model.AgentStageOptions{constants.StageDesign: {Effort: &agentEffort}},
	}
	efforts := model.AgentEffortChoices{EffortsByModel: map[string][]string{"openai/glm": {"low", "high", "max"}}}

	taskConfig := taskConfigService.BuildAgentTaskConfig(model.AgentStagePlan{Effort: "medium"}, constants.StageDesign, gateway, efforts)
	assert.Nil(t, taskConfig.Effort)
	assert.False(t, taskConfig.IsEffortConfirmed)

	taskConfig = taskConfigService.BuildAgentTaskConfig(model.AgentStagePlan{}, constants.StageDesign, gateway, efforts)
	assert.Equal(t, stringPtr("high"), taskConfig.Effort)
	assert.True(t, taskConfig.IsEffortConfirmed)
}

func TestEffortDefaultsFallBackToTheAgentWideOne(t *testing.T) {
	taskConfigService := NewAgentTaskConfigService(NewAppSettingsService(nil), nil, nil)
	agentWide, own := constants.EffortMax, constants.EffortMedium
	fromModel := model.AgentEffortDefault{Source: constants.EffortSourceModel}
	fromAgentWide := model.AgentEffortDefault{Effort: stringPtr("max"), Source: constants.EffortSourceAgent}
	fromAgentOwn := model.AgentEffortDefault{Effort: stringPtr("medium"), Source: constants.EffortSourceAgent}

	tests := []struct {
		name          string
		stageDefaults map[string]model.AgentStageOptions
		want          model.AgentEffortDefault
	}{
		{"without agent defaults the model decides", nil, fromModel},
		{"the agent-wide default covers a stage without one", map[string]model.AgentStageOptions{constants.StageDefaultsAll: {Effort: &agentWide}}, fromAgentWide},
		{"its own default beats the agent-wide one", map[string]model.AgentStageOptions{
			constants.StageDefaultsAll: {Effort: &agentWide}, constants.StageDesign: {Effort: &own}, constants.StageChat: {Effort: &own},
		}, fromAgentOwn},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			gateway := &model.AgentGateway{StageDefaults: tt.stageDefaults}

			assert.Equal(t, tt.want, taskConfigService.GetStageDefaults(gateway)[constants.StageDesign].Effort)
			assert.Equal(t, tt.want, taskConfigService.ChatEffortDefault(gateway))
			assert.Equal(t, 250, taskConfigService.GetStageDefaults(gateway)[constants.StageDesign].MaxTurns)
		})
	}
}

func TestModelDefaultPrefersTheChoiceOfTheAgent(t *testing.T) {
	taskConfigService := NewAgentTaskConfigService(NewAppSettingsService(nil), nil, nil)
	reported := stringPtr("openai/glm")

	tests := []struct {
		name          string
		models        []string
		modelOverride *string
		want          *string
	}{
		{"the choice of the agent wins", []string{"openai/glm", "openai/beam", "openai/kimi"}, stringPtr("openai/kimi"), stringPtr("openai/kimi")},
		{"without one the gateway decides", []string{"openai/glm", "openai/beam"}, nil, reported},
		{"a dropped choice falls back to the gateway", []string{"openai/glm", "openai/beam"}, stringPtr("openai/gone"), reported},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			gateway := &model.AgentGateway{Models: tt.models, ModelDefault: reported, ModelOverride: tt.modelOverride}

			assert.Equal(t, tt.want, taskConfigService.ModelDefault(gateway))
			assert.Equal(t, tt.want, taskConfigService.ModelChoices(gateway).ModelDefault)
			taskConfig := taskConfigService.BuildAgentTaskConfig(model.AgentStagePlan{}, constants.StageDesign, gateway, model.AgentEffortChoices{})
			assert.Equal(t, tt.want, taskConfig.Model)
		})
	}
}

func stringPtr(value string) *string {
	return &value
}
