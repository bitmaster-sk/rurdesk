package model

type AgentFleetItem struct {
	IdUserAgent int64  `json:"idUserAgent"`
	State       string `json:"state"`
	IsBusy      bool   `json:"isBusy"`
	// Waiting lists the work that waits for a person, newest run first; never nil.
	Waiting []AgentFleetWork `json:"waiting"`
	Working *AgentFleetWork  `json:"working"`
}

type AgentFleetWork struct {
	IdProject     int64   `json:"idProject"`
	IdIssuePublic *int64  `json:"idIssuePublic"`
	IssueTitle    *string `json:"issueTitle"`
	ReleaseName   *string `json:"releaseName"`
	Stage         string  `json:"stage"`
}

// AgentFleetRun is one run an agent executes or one that waits for a person.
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
	ReleaseName   *string
	// IdOwner is the user a chat run's conversation belongs to.
	IdOwner *int64
}
