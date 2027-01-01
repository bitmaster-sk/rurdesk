package model

import (
	"encoding/json"
	"time"
)

type AgentRunListItem struct {
	IdRun      int64  `json:"idRun"`
	Kind       string `json:"kind"`
	IsFinished bool   `json:"isFinished"`
	State      string `json:"state"`
	// WaitReason is one of constants.WaitReason*, nil for a run that does not wait for a person.
	WaitReason    *string `json:"waitReason"`
	IdUserAgent   int64   `json:"idUserAgent"`
	IdProject     *int64  `json:"idProject"`
	IdIssuePublic *int64  `json:"idIssuePublic"`
	IssueTitle    *string `json:"issueTitle"`
	IdRelease     *int64  `json:"idRelease"`
	ReleaseName   *string `json:"releaseName"`
	// IdConversation is nil also for a conversation about a report its owner may no longer see.
	IdConversation    *int64  `json:"idConversation"`
	ConversationTitle *string `json:"conversationTitle"`
	IdReport          *int64  `json:"idReport"`
	ReportName        *string `json:"reportName"`
	Stage             string  `json:"stage"`
	// Stages is empty for a private run; never nil.
	Stages []AgentRunStage `json:"stages"`
	// ElapsedMs is the time of the finished attempts, without the wait for a person.
	ElapsedMs int64 `json:"elapsedMs"`
	// RunningSince is the start of the attempt that runs now.
	RunningSince *time.Time `json:"runningSince"`
	// IsStale means that the running attempt has not reported for constants.StaleHeartbeatAge.
	IsStale bool `json:"isStale"`
	// CostUsd is nil when no attempt told its cost and for a private run.
	CostUsd         *float64  `json:"costUsd"`
	IsCostEstimated bool      `json:"isCostEstimated"`
	CreatedAt       time.Time `json:"createdAt"`
	// FinishedAt is the time finished runs are ordered by, of a conversation its last answer; nil for an active run.
	FinishedAt *time.Time `json:"finishedAt"`
}

type AgentRunStage struct {
	Stage string `json:"stage"`
	// Status has the values of AgentStageProgress.Status.
	Status string `json:"status"`
}

type AgentRunPageRes struct {
	Items      []*AgentRunListItem `json:"items"`
	NextCursor *string             `json:"nextCursor"`
}

// AgentRunListNotice carries whole runs, which replace what the client has.
type AgentRunListNotice struct {
	Runs []*AgentRunListItem `json:"runs"`
	// IdsRemoved are the runs that were deleted or that the recipient may no longer see.
	IdsRemoved []int64 `json:"idsRemoved"`
}

type AgentRunListFilter struct {
	// View is one of constants.RunView*.
	View        string
	IdUserAgent *int64
	IdProject   *int64
	// State and Kind are empty when they do not limit the list.
	State string
	Kind  string
	Limit int
	// After limits the page to runs that follow this one.
	After *AgentRunCursor
}

type AgentRunCursor struct {
	IdRun int64
	// State is set only for the active runs.
	State string
	// FinishedAt is set only for the finished runs.
	FinishedAt *time.Time
}

// AgentRunListRow is a run as it is stored. The caller must filter it by what the viewer may see.
type AgentRunListRow struct {
	IdRun int64
	// IdUserAgent is the agent of the active task when IsExecuting, the agent of the run otherwise.
	IdUserAgent   int64
	Kind          string
	IdProject     *int64
	Phase         string
	StagePlan     json.RawMessage
	IsExecuting   bool
	IsStale       bool
	IsPrClosed    bool
	HasIssue      bool
	IdIssuePublic *int64
	IssueTitle    *string
	IdAssignee    *int64
	IsIssueFinal  bool
	IdRelease     *int64
	ReleaseName   *string
	// IdOwner is the user the conversation of the run belongs to.
	IdOwner           *int64
	IdConversation    *int64
	ConversationTitle *string
	IdReport          *int64
	ReportName        *string
	IdReportProject   *int64
	IdReportCreator   *int64
	IsReportShared    bool
	CreatedAt         time.Time
	FinishedAt        *time.Time
}
