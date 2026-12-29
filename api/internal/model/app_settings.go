package model

// AppSettingsRes is the resolved view of all known settings (returned by GET /settings).
type AppSettingsRes struct {
	TablePageSize            int                        `json:"tablePageSize"`
	KanbanPageSize           int                        `json:"kanbanPageSize"`
	GanttBacklogPageSize     int                        `json:"ganttBacklogPageSize"`
	SprintVelocityLimit      int                        `json:"sprintVelocityLimit"`
	UserApiKeyLimit          int                        `json:"userApiKeyLimit"`
	IsAgentThinkingPersisted bool                       `json:"isAgentThinkingPersisted"`
	AgentThinkingMaxKb       int                        `json:"agentThinkingMaxKb"`
	AttachmentMaxSizeMb      int                        `json:"attachmentMaxSizeMb"`
	AgentStageDefaults       map[string]AppStageDefault `json:"agentStageDefaults"`
	WikiAlwaysTokenLimit     int                        `json:"wikiAlwaysTokenLimit"`
	PlantUmlServerUrl        string                     `json:"plantUmlServerUrl"`
}

// UpdateAppSettingsReq is a partial update — nil fields are left unchanged.
type UpdateAppSettingsReq struct {
	TablePageSize            *int                       `json:"tablePageSize"`
	KanbanPageSize           *int                       `json:"kanbanPageSize"`
	GanttBacklogPageSize     *int                       `json:"ganttBacklogPageSize"`
	SprintVelocityLimit      *int                       `json:"sprintVelocityLimit"`
	UserApiKeyLimit          *int                       `json:"userApiKeyLimit"`
	IsAgentThinkingPersisted *bool                      `json:"isAgentThinkingPersisted"`
	AgentThinkingMaxKb       *int                       `json:"agentThinkingMaxKb"`
	AttachmentMaxSizeMb      *int                       `json:"attachmentMaxSizeMb"`
	AgentStageDefaults       map[string]AppStageDefault `json:"agentStageDefaults"`
	WikiAlwaysTokenLimit     *int                       `json:"wikiAlwaysTokenLimit"`
	PlantUmlServerUrl        *string                    `json:"plantUmlServerUrl"`
}

// AppStageDefault is what the settings give every agent for one stage.
type AppStageDefault struct {
	MaxTurns *int `json:"maxTurns"`
}
