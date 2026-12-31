package model

import "encoding/json"

type StageExecutePayload struct {
	IdTask    int64            `json:"idTask"`
	Stage     string           `json:"stage"`
	AttemptNo int              `json:"attemptNo"`
	PrBranch  string           `json:"prBranch"`
	Repo      *AgentRunGitRepo `json:"repo"`
	Model     string           `json:"model"`
	MaxTurns  int              `json:"maxTurns"`
	Effort    string           `json:"effort"`
	// IsEffortConfirmed is set when the tracker knows the model has the effort level.
	IsEffortConfirmed bool           `json:"isEffortConfirmed"`
	ContextBundle     *ContextBundle `json:"contextBundle"`
	// RunToken is the MCP token of this attempt; a conversation turn's is scoped to its conversation.
	RunToken string `json:"runToken"`
}

// List elements stay raw so one malformed entry is skipped instead of failing the whole stage.
type ContextBundle struct {
	Agent             *Agent                `json:"agent"`
	Issue             *Issue                `json:"issue"`
	ReviewThread      []json.RawMessage     `json:"reviewThread"`
	ApprovedDesign    *Message              `json:"approvedDesign"`
	ApprovedImplPlan  *Message              `json:"approvedImplPlan"`
	RejectedOutput    *Message              `json:"rejectedOutput"`
	ApprovedMockupRef *string               `json:"approvedMockupRef"`
	Skills            []json.RawMessage     `json:"skills"`
	Wiki              *WikiPromptContext    `json:"wiki"`
	WikiProposals     []json.RawMessage     `json:"wikiProposals"`
	IsShortWorkflow   bool                  `json:"isShortWorkflow"`
	Release           *ReleasePromptContext `json:"release"`
	// ResumedAfter is the reason the previous attempt of this stage stopped
	// ("" when it did not fail or was not cancelled); IsRevision is set when an
	// earlier attempt completed and the user sent the stage back.
	ResumedAfter string `json:"resumedAfter"`
	IsRevision   bool   `json:"isRevision"`
	// IdMessageSeen is the newest message the previous completed attempt of this stage was given;
	// people's comments above it are feedback that attempt has not seen. Absent on a first attempt.
	IdMessageSeen *int64 `json:"idMessageSeen"`
	// HistoryTruncated is set when a conversation turn's reviewThread lost its oldest messages.
	HistoryTruncated bool           `json:"historyTruncated"`
	Chat             *ChatContext   `json:"chat"`
	Report           *ReportContext `json:"report"`
	Project          *Project       `json:"project"`
}
