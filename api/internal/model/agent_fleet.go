package model

import "time"

type AgentFleetItem struct {
	IdUserAgent int64  `json:"idUserAgent"`
	State       string `json:"state"`
	IsBusy      bool   `json:"isBusy"`
	// QueueCount is the number of runs that are ready to start.
	QueueCount int `json:"queueCount"`
	// Waiting lists the work that waits for a person, newest run first and pull requests
	// that wait for a merge last; never nil.
	Waiting []AgentFleetWork `json:"waiting"`
	// Failed lists the work whose latest run failed, newest run first; never nil.
	Failed  []AgentFleetWork `json:"failed"`
	Working *AgentFleetWork  `json:"working"`
}

type AgentFleetWork struct {
	IdProject     int64   `json:"idProject"`
	IdIssuePublic *int64  `json:"idIssuePublic"`
	IssueTitle    *string `json:"issueTitle"`
	IdRelease     *int64  `json:"idRelease"`
	ReleaseName   *string `json:"releaseName"`
	Stage         string  `json:"stage"`
	// ElapsedMs is the time of the finished attempts, without the wait for a person.
	ElapsedMs int64 `json:"elapsedMs"`
	// RunningSince is the start of the attempt that runs now.
	RunningSince *time.Time `json:"runningSince"`
	// IsStale means that the running attempt has not reported for constants.StaleHeartbeatAge.
	IsStale bool `json:"isStale"`
	// WaitReason is one of constants.WaitReason*, nil for work that does not wait for a person.
	WaitReason *string `json:"waitReason"`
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
	// IdOwner is the user a chat run's conversation belongs to.
	IdOwner *int64
}

// TaskAttempt is the part of an agent task that the time of its run is counted from.
type TaskAttempt struct {
	Status     string
	StartedAt  *time.Time
	FinishedAt *time.Time
}
