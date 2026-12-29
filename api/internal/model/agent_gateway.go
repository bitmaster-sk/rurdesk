package model

import (
	"slices"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
)

// AgentGateway: ModelDefault and ModelsWithoutThinking are what the gateway reported, ModelOverride is the
// default model an admin chose for the agent. EffortsByModel is filled only for the admin.
type AgentGateway struct {
	IdGateway             int64                        `json:"idGateway"         db:"id_gateway"`
	IdUserAgent           int64                        `json:"idUserAgent"       db:"id_user_agent"`
	GatewayUrl            string                       `json:"gatewayUrl"        db:"gateway_url"`
	WebhookSecret         []byte                       `json:"-"                 db:"webhook_secret"`
	Models                []string                     `json:"models"            db:"models"`
	ModelDefault          *string                      `json:"modelDefault"      db:"model_default"`
	ModelOverride         *string                      `json:"modelOverride"     db:"model_override"`
	ModelsReportedAt      *time.Time                   `json:"modelsReportedAt"  db:"models_reported_at"`
	MaxTurnsLimit         *int                         `json:"maxTurnsLimit"     db:"max_turns_limit"`
	StageDefaults         map[string]AgentStageOptions `json:"stageDefaults"     db:"stage_defaults"`
	ModelsWithoutThinking []string                     `json:"-"                 db:"models_without_thinking"`
	EffortsByModel        map[string][]string          `json:"effortsByModel"    db:"-"`
	CreatedAt             time.Time                    `json:"createdAt"         db:"created_at"`
}

// AgentModelChoices is what an agent offers to pick from: the models of its gateway and the one it runs on
// when nobody picks.
type AgentModelChoices struct {
	Models       []string `json:"models"`
	ModelDefault *string  `json:"modelDefault"`
}

// AgentEffortChoices tells the effort levels of an agent's models. EffortsByModel leaves out a model
// whose levels are unknown; an empty list means the model does not think or has none to choose from.
type AgentEffortChoices struct {
	EffortsByModel map[string][]string `json:"effortsByModel"`
}

// AgentChatChoices is what the chat with an agent offers to pick from.
type AgentChatChoices struct {
	AgentModelChoices
	AgentEffortChoices
	EffortDefault AgentEffortDefault `json:"effortDefault"`
}

func (gw *AgentGateway) IsSupportedModel(model string) bool {
	return slices.Contains(gw.Models, model)
}

// The stage list must stay equal to constants.SkillStages, StageChat and StageDefaultsAll.
type CreateAgentGatewayReq struct {
	GatewayUrl    string                       `json:"gatewayUrl"    binding:"required,url"`
	ModelOverride *string                      `json:"modelOverride"`
	StageDefaults map[string]AgentStageOptions `json:"stageDefaults" binding:"omitempty,dive,keys,oneof=brainstorming design implementation_plan implementation release_notes chat default,endkeys"`
}

// StoredStageDefaults drops what inherits, and the turn limit where only an effort applies.
func (req CreateAgentGatewayReq) StoredStageDefaults() map[string]AgentStageOptions {
	defaults := map[string]AgentStageOptions{}
	for stage, stageDefault := range req.StageDefaults {
		if !constants.IsSkillStage(stage) {
			stageDefault.MaxTurns = nil
		}
		if stageDefault.MaxTurns != nil || stageDefault.Effort != nil {
			defaults[stage] = stageDefault
		}
	}
	return defaults
}

type GatewayRecoveredReq struct {
	Models        []string `json:"models"`
	ModelDefault  string   `json:"modelDefault"`
	MaxTurnsLimit int      `json:"maxTurnsLimit"`
}

type GatewayModelThinkingReq struct {
	IsThinkingByModel map[string]bool `json:"isThinkingByModel" binding:"required"`
}

type CreateAgentGatewayRes struct {
	AgentGateway
	TrackerToGatewayToken string `json:"trackerToGatewayToken"`
}
