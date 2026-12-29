package service

import (
	"context"
	"fmt"
	"maps"
	"slices"
	"strings"

	"github.com/bitmaster-sk/rurdesk/api/internal/aimodel"
	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
)

type AgentTaskConfig struct {
	Model        *string
	MaxTurns     int
	FallbackFrom *string
	Effort       *string
	// IsEffortConfirmed: the model is known to have the level.
	IsEffortConfirmed bool
}

type AgentTaskConfigService struct {
	settings    *AppSettingsService
	agentGwRepo *repository.AgentGatewayRepository
	aiModelRepo *repository.AiModelRepository
}

func NewAgentTaskConfigService(settings *AppSettingsService, agentGwRepo *repository.AgentGatewayRepository, aiModelRepo *repository.AiModelRepository) *AgentTaskConfigService {
	return &AgentTaskConfigService{settings: settings, agentGwRepo: agentGwRepo, aiModelRepo: aiModelRepo}
}

func (s *AgentTaskConfigService) GetStageDefaults(gw *model.AgentGateway) map[string]model.AgentStageDefault {
	defaults := make(map[string]model.AgentStageDefault, len(constants.SkillStages))
	for _, stage := range constants.SkillStages {
		defaults[stage] = s.stageDefault(gw, stage)
	}
	return defaults
}

func (s *AgentTaskConfigService) stageDefault(gw *model.AgentGateway, stage string) model.AgentStageDefault {
	agentDefault := gw.StageDefaults[stage]
	maxTurns := s.settings.AgentMaxTurns(stage)
	if agentDefault.MaxTurns != nil {
		maxTurns = *agentDefault.MaxTurns
	}
	return model.AgentStageDefault{
		MaxTurns: capTurns(maxTurns, gw),
		Effort:   s.effortDefault(gw, stage),
	}
}

func (s *AgentTaskConfigService) ChatEffortDefault(gw *model.AgentGateway) model.AgentEffortDefault {
	return s.effortDefault(gw, constants.StageChat)
}

func (s *AgentTaskConfigService) effortDefault(gw *model.AgentGateway, stage string) model.AgentEffortDefault {
	agentEffort := gw.StageDefaults[stage].Effort
	if agentEffort == nil {
		agentEffort = gw.StageDefaults[constants.StageDefaultsAll].Effort
	}
	if agentEffort != nil {
		return model.AgentEffortDefault{Effort: agentEffort, Source: constants.EffortSourceAgent}
	}
	return model.AgentEffortDefault{Source: constants.EffortSourceModel}
}

// ModelDefault is the model the agent runs on when nobody picks one: the one chosen for it, or the one its
// gateway reported when there is none or the gateway does not offer it.
func (s *AgentTaskConfigService) ModelDefault(gw *model.AgentGateway) *string {
	if gw.ModelOverride != nil && gw.IsSupportedModel(*gw.ModelOverride) {
		return gw.ModelOverride
	}
	return gw.ModelDefault
}

func (s *AgentTaskConfigService) ModelChoices(gw *model.AgentGateway) model.AgentModelChoices {
	choices := model.AgentModelChoices{Models: gw.Models, ModelDefault: s.ModelDefault(gw)}
	if choices.Models == nil {
		choices.Models = []string{}
	}
	return choices
}

// LoadModelEfforts tells what the tracker knows about the models the gateway offers.
func (s *AgentTaskConfigService) LoadModelEfforts(ctx context.Context, gw *model.AgentGateway) (model.AgentEffortChoices, error) {
	names := make([]string, len(gw.Models))
	for index, id := range gw.Models {
		names[index] = aimodel.Name(id)
	}
	namesWithoutThinking, err := s.aiModelRepo.LoadNamesWithoutThinking(ctx, names)
	if err != nil {
		return model.AgentEffortChoices{}, err
	}
	effortsByName, err := s.aiModelRepo.LoadEffortsByName(ctx, names)
	if err != nil {
		return model.AgentEffortChoices{}, err
	}
	effortsByModel := map[string][]string{}
	for _, id := range gw.Models {
		if slices.Contains(namesWithoutThinking, aimodel.Name(id)) || slices.Contains(gw.ModelsWithoutThinking, id) {
			effortsByModel[id] = []string{}
			continue
		}
		// A local Ollama model can share its name with a cloud one but handles the effort differently.
		if efforts, ok := effortsByName[aimodel.Name(id)]; ok && !strings.HasPrefix(id, "ollama/") {
			effortsByModel[id] = efforts
		}
	}
	return model.AgentEffortChoices{EffortsByModel: effortsByModel}, nil
}

// LoadChatModels is what the chat offers for the agent; a nil gateway offers nothing.
func (s *AgentTaskConfigService) LoadChatModels(ctx context.Context, gw *model.AgentGateway) (model.AgentChatChoices, error) {
	if gw == nil {
		gw = &model.AgentGateway{}
	}
	efforts, err := s.LoadModelEfforts(ctx, gw)
	if err != nil {
		return model.AgentChatChoices{}, err
	}
	return model.AgentChatChoices{
		AgentModelChoices:  s.ModelChoices(gw),
		AgentEffortChoices: efforts,
		EffortDefault:      s.ChatEffortDefault(gw),
	}, nil
}

// ResolveEffort returns the effort to send to the model, nil leaving it to the model, and whether the
// model is known to have that level. The client shows the same decision before the run
// (AgentEffortConverter), so keep the two alike.
func ResolveEffort(efforts model.AgentEffortChoices, chosenModel, effort *string) (*string, bool) {
	if effort == nil || chosenModel == nil {
		return effort, false
	}
	levels, isKnown := efforts.EffortsByModel[*chosenModel]
	if !isKnown {
		return effort, false
	}
	if !slices.Contains(levels, *effort) {
		return nil, false
	}
	return effort, true
}

func (s *AgentTaskConfigService) ApplyToOverviews(ctx context.Context, entries []*model.AgentOverview) error {
	idsUserAgent := make([]int64, len(entries))
	for i, entry := range entries {
		idsUserAgent[i] = entry.IdUserAgent
	}
	gatewayByAgent, err := s.agentGwRepo.LoadByAgentUsers(ctx, idsUserAgent)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		gateway, ok := gatewayByAgent[entry.IdUserAgent]
		if !ok {
			gateway = &model.AgentGateway{Models: []string{}}
		}
		entry.AgentModelChoices = s.ModelChoices(gateway)
		entry.MaxTurnsLimit = gateway.MaxTurnsLimit
		entry.DefaultsByStage = s.GetStageDefaults(gateway)
		entry.AgentEffortChoices, err = s.LoadModelEfforts(ctx, gateway)
		if err != nil {
			return err
		}
	}
	return nil
}

func (s *AgentTaskConfigService) ValidateChoices(gateway *model.AgentGateway, choices model.RunChoices) error {
	stages := slices.Collect(maps.Keys(choices.IdsSkillByStage))
	stages = slices.AppendSeq(stages, maps.Keys(choices.ModelByStage))
	stages = slices.AppendSeq(stages, maps.Keys(choices.MaxTurnsByStage))
	stages = slices.AppendSeq(stages, maps.Keys(choices.EffortByStage))
	for _, stage := range stages {
		if !constants.IsSkillStage(stage) {
			return errs.ErrBadRequest.WithMessage("unknown stage: " + stage)
		}
	}
	for stage, maxTurns := range choices.MaxTurnsByStage {
		if maxTurns < 1 || maxTurns > constants.MaxAgentTurns {
			return errs.ErrValidation.WithMessage(fmt.Sprintf("maxTurns of %s must be between 1 and %d", stage, constants.MaxAgentTurns))
		}
	}
	efforts := append(slices.Collect(maps.Values(choices.EffortByStage)), choices.Effort)
	for _, effort := range efforts {
		if effort != "" && !constants.IsEffort(effort) {
			return errs.ErrValidation.WithMessage("effort must be one of " + strings.Join(constants.Efforts, ", "))
		}
	}
	models := append(slices.Collect(maps.Values(choices.ModelByStage)), choices.Model)
	for _, chosen := range models {
		if chosen != "" && !gateway.IsSupportedModel(chosen) {
			return errs.ErrAgentModelNotOffered.WithMessage("the agent does not offer the model " + chosen)
		}
	}
	return nil
}

func (s *AgentTaskConfigService) BuildAgentTaskConfig(plan model.AgentStagePlan, stage string, gw *model.AgentGateway, efforts model.AgentEffortChoices) AgentTaskConfig {
	entry := stageEntry(plan, stage)
	stageDefault := s.stageDefault(gw, stage)
	taskConfig := AgentTaskConfig{MaxTurns: capTurns(entry.MaxTurns, gw), Effort: chosenEffort(plan, entry, stageDefault)}
	if taskConfig.MaxTurns == 0 {
		taskConfig.MaxTurns = stageDefault.MaxTurns
	}

	if len(gw.Models) == 0 {
		return taskConfig
	}
	requested := entry.Model
	if requested == "" {
		requested = plan.Model
	}
	switch {
	case requested == "":
		taskConfig.Model = s.ModelDefault(gw)
	case gw.IsSupportedModel(requested):
		taskConfig.Model = &requested
	default:
		taskConfig.Model = s.ModelDefault(gw)
		taskConfig.FallbackFrom = &requested
	}
	taskConfig.Effort, taskConfig.IsEffortConfirmed = ResolveEffort(efforts, taskConfig.Model, taskConfig.Effort)
	return taskConfig
}

func chosenEffort(plan model.AgentStagePlan, entry model.AgentStagePlanEntry, stageDefault model.AgentStageDefault) *string {
	for _, effort := range []string{entry.Effort, plan.Effort} {
		if effort != "" {
			return &effort
		}
	}
	return stageDefault.Effort.Effort
}

func stageEntry(plan model.AgentStagePlan, stage string) model.AgentStagePlanEntry {
	for _, entry := range plan.Stages {
		if entry.Name == stage {
			return entry
		}
	}
	return model.AgentStagePlanEntry{}
}

// The gateway rejects a stage over its limit, so the tracker must never send one.
func capTurns(maxTurns int, gw *model.AgentGateway) int {
	if gw.MaxTurnsLimit != nil && maxTurns > *gw.MaxTurnsLimit {
		return *gw.MaxTurnsLimit
	}
	return maxTurns
}
