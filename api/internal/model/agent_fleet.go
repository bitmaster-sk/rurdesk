package model

import "time"

type AgentFleetItem struct {
	IdUserAgent int64 `json:"idUserAgent"`
	// State, IsBusy and QueueCount count also the work the viewer may not see.
	State string `json:"state"`
	// OfflineSince is the start of the gateway outage, nil unless State is offline.
	OfflineSince *time.Time `json:"offlineSince"`
	IsBusy       bool       `json:"isBusy"`
	// QueueCount is the number of runs that are ready to start.
	QueueCount int `json:"queueCount"`
	// Waiting lists the work that waits for a person, newest run first and pull requests
	// that wait for a merge last; never nil.
	Waiting []AgentFleetWork `json:"waiting"`
	// Failed lists the work whose latest run failed, newest run first; never nil.
	Failed          []AgentFleetWork `json:"failed"`
	Working         *AgentFleetWork  `json:"working"`
	IsHiddenWaiting bool             `json:"isHiddenWaiting"`
	IsHiddenFailed  bool             `json:"isHiddenFailed"`
}

type AgentFleetWork struct {
	IdProject     *int64  `json:"idProject"`
	IdIssuePublic *int64  `json:"idIssuePublic"`
	IssueTitle    *string `json:"issueTitle"`
	IdRelease     *int64  `json:"idRelease"`
	ReleaseName   *string `json:"releaseName"`
	// IdConversation and ConversationTitle are set only for a conversation of the viewer, IdReport and
	// ReportName when it is about a report.
	IdConversation    *int64  `json:"idConversation"`
	ConversationTitle *string `json:"conversationTitle"`
	IdReport          *int64  `json:"idReport"`
	ReportName        *string `json:"reportName"`
	Stage             string  `json:"stage"`
	// ElapsedMs is the time of the finished attempts, without the wait for a person.
	ElapsedMs int64 `json:"elapsedMs"`
	// RunningSince is the start of the attempt that runs now.
	RunningSince *time.Time `json:"runningSince"`
	// IsStale means that the running attempt has not reported for constants.StaleHeartbeatAge.
	IsStale bool `json:"isStale"`
	// WaitReason is one of constants.WaitReason*, nil for work that does not wait for a person.
	WaitReason *string `json:"waitReason"`
}

type AgentFleetNotice struct {
	// IsFull means that Agents is the whole fleet and replaces what the client has.
	IsFull     bool              `json:"isFull"`
	Agents     []*AgentFleetItem `json:"agents"`
	IdsRemoved []int64           `json:"idsRemoved"`
}

type AgentProject struct {
	IdUserAgent int64
	IdProject   int64
}

// AgentFleetRun is one run an agent executes, or one that is queued, waits for a person or failed.
type AgentFleetRun struct {
	IdRun int64
	// IdUserAgent is the agent of the active task when IsExecuting, the agent of the run otherwise.
	IdUserAgent   int64
	Kind          string
	IdProject     *int64
	Phase         string
	IsExecuting   bool
	Stage         string
	HasIssue      bool
	IdIssuePublic *int64
	IssueTitle    *string
	IdAssignee    *int64
	IsIssueFinal  bool
	IdRelease     *int64
	ReleaseName   *string
	IsStale       bool
	// IsPrClosed means that the run failed because its pull request was closed without a merge.
	IsPrClosed bool
	Attempts   []TaskAttempt
	// IdOwner is the user the conversation of the run belongs to.
	IdOwner           *int64
	IdConversation    *int64
	ConversationTitle *string
	IdReport          *int64
	ReportName        *string
}

// TaskAttempt is the part of an agent task that the lists of runs count time, stages and cost from.
type TaskAttempt struct {
	IdUserAgent   *int64
	Stage         string
	AttemptNo     int
	Status        string
	CreatedAt     time.Time
	StartedAt     *time.Time
	FinishedAt    *time.Time
	CostUsd       *float64
	CostEstimated bool
}
