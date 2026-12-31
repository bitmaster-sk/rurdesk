package model

import (
	"encoding/json"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
)

type AgentRun struct {
	IdRun             int64           `json:"idRun"            db:"id_run"`
	IdIssue           *int64          `json:"idIssue"          db:"id_issue"`
	IdRelease         *int64          `json:"idRelease"        db:"id_release"`
	IdUserAgent       int64           `json:"idUserAgent"        db:"id_user_agent"`
	IdProject         int64           `json:"idProject"        db:"id_project"`
	Kind              string          `json:"kind"             db:"kind"`
	IdGitIntegration  *int64          `json:"idGitIntegration" db:"id_git_integration"`
	BaseBranch        *string         `json:"baseBranch"       db:"base_branch"`
	Phase             string          `json:"phase"            db:"phase"`
	StagePlan         json.RawMessage `json:"stagePlan"        db:"stage_plan"`
	QueuePosition     *int            `json:"queuePosition"    db:"queue_position"`
	PrUrl             *string         `json:"prUrl"            db:"pr_url"`
	PrHostType        *string         `json:"prHostType"       db:"pr_host_type"`
	PrId              *string         `json:"prId"             db:"pr_id"`
	BranchName        *string         `json:"branchName"       db:"branch_name"`
	ErrorMessage      *string         `json:"errorMessage"     db:"error_message"`
	ApprovedMockupRef *string         `json:"approvedMockupRef" db:"approved_mockup_ref"`
	StartedAt         *time.Time      `json:"startedAt"        db:"started_at"`
	FinishedAt        *time.Time      `json:"finishedAt"       db:"finished_at"`
	CreatedAt         time.Time       `json:"createdAt"        db:"created_at"`
}

// IsPrivate tells whether only the run's owner may see it.
func (r *AgentRun) IsPrivate() bool {
	return constants.IsPrivateRunKind(r.Kind)
}

type AgentRunGitRepo struct {
	CloneUrl       string `json:"cloneUrl"`
	Host           string `json:"host"`
	RepoPath       string `json:"repoPath"`
	BaseBranch     string `json:"baseBranch"`
	EncryptedToken string `json:"encryptedToken"`
}

type AgentRunWithEvents struct {
	AgentRun
	Events          []*AgentRunEvent     `json:"events"`
	Stages          []AgentStageProgress `json:"stages"`
	IsParked        bool                 `json:"isParked"`
	IsAgentAssigned bool                 `json:"isAgentAssigned"`
	// IdMessageSeen is the newest issue message the latest completed attempt was given; nil until one completes.
	IdMessageSeen *int64 `json:"idMessageSeen"`
}

// AgentStageProgress is one row of the run timeline, derived server-side from
// the stage plan + tasks + events so the client doesn't reconstruct progression
// from raw phase transitions. Note is an i18n token, not display text: e.g.
// "no_clarifications" | "submitted" | "pr_opened".
type AgentStageProgress struct {
	Stage       string     `json:"stage"`
	Status      string     `json:"status"` // pending|active|done|awaiting_approval|failed|skipped
	Note        string     `json:"note,omitempty"`
	AttemptNo   int        `json:"attemptNo,omitempty"`
	IdUserAgent *int64     `json:"idUserAgent,omitempty"` // which agent executed this stage (provenance)
	At          *time.Time `json:"at,omitempty"`          // finishedAt (done/failed) or startedAt (active)
	ApprovedAt  *time.Time `json:"approvedAt,omitempty"`  // user approval waypoint
	// ErrorReason is a stable code (e.g. provider_credit_exhausted) translated via
	// i18n; ErrorDetail is the raw provider/agent message. Set only on failure.
	ErrorReason       *string  `json:"errorReason,omitempty"`
	ErrorDetail       *string  `json:"errorDetail,omitempty"`
	IdResultMessage   *int64   `json:"idResultMessage,omitempty"`
	ThinkingTail      *string  `json:"thinkingTail,omitempty"`
	HasThinking       bool     `json:"hasThinking,omitempty"`
	Model             *string  `json:"model,omitempty"`
	MaxTurns          *int     `json:"maxTurns,omitempty"`
	Effort            *string  `json:"effort,omitempty"`
	ModelFallbackFrom *string  `json:"modelFallbackFrom,omitempty"`
	Attempts          int      `json:"attempts"`
	TokensUsed        int      `json:"tokensUsed"`
	ToolCallsCount    int      `json:"toolCallsCount"`
	DurationMs        int      `json:"durationMs"`
	InputTokens       int      `json:"inputTokens"`
	OutputTokens      int      `json:"outputTokens"`
	CacheReadTokens   int      `json:"cacheReadTokens"`
	CacheWriteTokens  int      `json:"cacheWriteTokens"`
	CostUsd           *float64 `json:"costUsd"`
	CostEstimated     bool     `json:"costEstimated"`
}

type AgentRunEvent struct {
	IdEvent   int64           `json:"idEvent"   db:"id_event"`
	IdRun     int64           `json:"idRun"     db:"id_run"`
	FromPhase *string         `json:"fromPhase" db:"from_phase"`
	ToPhase   *string         `json:"toPhase"   db:"to_phase"`
	ActorType string          `json:"actorType" db:"actor_type"`
	IdUser    *int64          `json:"idUser"    db:"id_user"`
	Reason    *string         `json:"reason"    db:"reason"`
	Payload   json.RawMessage `json:"payload"   db:"payload"`
	CreatedAt time.Time       `json:"createdAt" db:"created_at"`
}

type ModelFallbackPayload struct {
	IdTask    int64  `json:"idTask"`
	Requested string `json:"requested"`
	Used      string `json:"used"`
}

type AgentTask struct {
	IdTask           int64      `json:"idTask"          db:"id_task"`
	IdRun            int64      `json:"idRun"           db:"id_run"`
	IdUserAgent      *int64     `json:"idUserAgent"       db:"id_user_agent"`
	Stage            string     `json:"stage"           db:"stage"`
	AttemptNo        int        `json:"attemptNo"       db:"attempt_no"`
	Status           string     `json:"status"          db:"status"`
	IdResultMessage  *int64     `json:"idResultMessage" db:"id_result_message"`
	ErrorReason      *string    `json:"errorReason"     db:"error_reason"`
	ErrorDetail      *string    `json:"errorDetail"     db:"error_detail"`
	TokensUsed       *int       `json:"tokensUsed"      db:"tokens_used"`
	DurationMs       *int       `json:"durationMs"      db:"duration_ms"`
	ToolCallsCount   *int       `json:"toolCallsCount"  db:"tool_calls_count"`
	InputTokens      *int       `json:"inputTokens"     db:"input_tokens"`
	OutputTokens     *int       `json:"outputTokens"    db:"output_tokens"`
	CacheReadTokens  *int       `json:"cacheReadTokens" db:"cache_read_tokens"`
	CacheWriteTokens *int       `json:"cacheWriteTokens" db:"cache_write_tokens"`
	CostUsd          *float64   `json:"costUsd"         db:"cost_usd"`
	CostEstimated    bool       `json:"costEstimated"   db:"cost_estimated"`
	StartedAt        *time.Time `json:"startedAt"       db:"started_at"`
	FinishedAt       *time.Time `json:"finishedAt"      db:"finished_at"`
	LastHeartbeatAt  *time.Time `json:"lastHeartbeatAt" db:"last_heartbeat_at"`
	CreatedAt        time.Time  `json:"createdAt"       db:"created_at"`
	ThinkingTail     *string    `json:"thinkingTail"  db:"thinking_tail"`
	HasThinking      bool       `json:"hasThinking"     db:"-"`
	Model            *string    `json:"model"           db:"model"`
	MaxTurns         *int       `json:"maxTurns"        db:"max_turns"`
	Effort           *string    `json:"effort"          db:"effort"`
	ChatMode         *string    `json:"chatMode,omitempty" db:"chat_mode"`
	IdMessageSeen    *int64     `json:"idMessageSeen"   db:"id_message_seen"`
}

type AgentStagePlan struct {
	Model  string                `json:"model,omitempty"`
	Effort string                `json:"effort,omitempty"`
	Stages []AgentStagePlanEntry `json:"stages"`
}

type AgentStagePlanEntry struct {
	Name      string  `json:"name"`
	Skippable bool    `json:"skippable"`
	Skip      bool    `json:"skip"`
	IdsSkill  []int64 `json:"idsSkill,omitempty"`
	Model     string  `json:"model,omitempty"`
	MaxTurns  int     `json:"maxTurns,omitempty"`
	Effort    string  `json:"effort,omitempty"`
}

// CompleteStageReq is the body of POST /private/agent/task/:idTask/complete,
// also used as the MCP complete_stage tool parameter payload.
type CompleteStageReq struct {
	Outcome        string  `json:"outcome"        binding:"required,oneof=output_submitted question_asked no_action_needed errored"`
	Message        string  `json:"message"`
	MessageKind    string  `json:"messageKind"`
	PrUrl          string  `json:"prUrl"`
	BranchName     string  `json:"branchName"`
	PrTitle        string  `json:"prTitle"`
	PrBody         string  `json:"prBody"`
	TokensUsed     *int    `json:"tokensUsed"`
	DurationMs     *int    `json:"durationMs"`
	ToolCallsCount *int    `json:"toolCallsCount"`
	ErrorReason    *string `json:"errorReason"`
	ErrorDetail    *string `json:"errorDetail"`
	// Definition is the report an agent drafts, a JSON object or a text that holds one.
	Definition json.RawMessage `json:"definition"`
}

type CompleteStageRes struct {
	IdTask    int64  `json:"idTask"`
	Status    string `json:"status"`
	NextPhase string `json:"nextPhase"`
}

type RunStatsRes struct {
	TotalTokensUsed       int            `json:"totalTokensUsed"`
	TotalDurationMs       int            `json:"totalDurationMs"`
	TotalToolCallsCount   int            `json:"totalToolCallsCount"`
	TotalInputTokens      int            `json:"totalInputTokens"`
	TotalOutputTokens     int            `json:"totalOutputTokens"`
	TotalCacheReadTokens  int            `json:"totalCacheReadTokens"`
	TotalCacheWriteTokens int            `json:"totalCacheWriteTokens"`
	TotalCostUsd          *float64       `json:"totalCostUsd"`
	CostEstimated         bool           `json:"costEstimated"`
	AttemptsPerStage      map[string]int `json:"attemptsPerStage"`
	FailedAttempts        int            `json:"failedAttempts"`
	TokensByModel         map[string]int `json:"tokensByModel"`
}

// AgentStatsNotice is the SubjectAgentStats broadcast payload: pushes
// freshly-aggregated run stats so the client patches state without a roundtrip.
type AgentStatsNotice struct {
	IdRun int64        `json:"idRun"`
	Stats *RunStatsRes `json:"stats"`
}

type RunChoices struct {
	IdsSkillByStage map[string][]int64 `json:"idsSkillByStage"`
	IsShortWorkflow bool               `json:"isShortWorkflow"`
	Model           string             `json:"model"`
	ModelByStage    map[string]string  `json:"modelByStage"`
	MaxTurnsByStage map[string]int     `json:"maxTurnsByStage"`
	Effort          string             `json:"effort"`
	EffortByStage   map[string]string  `json:"effortByStage"`
}

type CreateAgentRunReq struct {
	IdUserAgent int64 `json:"idUserAgent" binding:"required"`
	RunChoices
}

type UpdateAgentRunWorkflowReq struct {
	IsShortWorkflow bool `json:"isShortWorkflow"`
}

// SetRunPrReq is consumed by AgentRunRepository.SetPrInfo, populated from the
// PR the backend opened or reused on the git host at complete_stage time.
type SetRunPrReq struct {
	PrUrl            string `json:"prUrl"            binding:"required,url"`
	PrId             string `json:"prId"             binding:"required"`
	PrHostType       string `json:"prHostType"       binding:"required,oneof=github gitlab gitea"`
	BranchName       string `json:"branchName"       binding:"required"`
	IdGitIntegration int64  `json:"idGitIntegration" binding:"required"`
}
