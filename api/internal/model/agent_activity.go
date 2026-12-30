package model

import "time"

type AgentActivityItem struct {
	IdEvent   int64     `json:"idEvent"`
	CreatedAt time.Time `json:"createdAt"`
	Type      string    `json:"type"`
	// Stage is nil for a run that was queued and for one that had no task yet.
	Stage       *string `json:"stage"`
	IdUserAgent int64   `json:"idUserAgent"`
	// IdUser is the person or the agent that stepped in, nil for the work of the agent and the system.
	IdUser        *int64  `json:"idUser"`
	IdProject     *int64  `json:"idProject"`
	IdIssuePublic *int64  `json:"idIssuePublic"`
	IssueTitle    *string `json:"issueTitle"`
	IdRelease     *int64  `json:"idRelease"`
	ReleaseName   *string `json:"releaseName"`
}

type AgentActivityPageRes struct {
	Items      []*AgentActivityItem `json:"items"`
	NextCursor *string              `json:"nextCursor"`
}

type AgentActivityFilter struct {
	IdUserAgent *int64
	// IdEventBefore limits the page to older events.
	IdEventBefore *int64
	Limit         int
}

type AgentActivityEvent struct {
	IdEvent       int64
	CreatedAt     time.Time
	FromPhase     *string
	ToPhase       *string
	ActorType     string
	Reason        *string
	IdUser        *int64
	Kind          string
	IdProject     *int64
	IdUserAgent   int64
	Stage         *string
	IdIssuePublic *int64
	IssueTitle    *string
	IdRelease     *int64
	ReleaseName   *string
}
