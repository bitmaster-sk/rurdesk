package common

import "context"

type RunID string

// Stage names mirror api/internal/constants/agent.go StageDefinitions.
const (
	StagePickup             = "pickup"
	StageBrainstorming      = "brainstorming"
	StageDesign             = "design"
	StageImplementationPlan = "implementation_plan"
	StageImplementation     = "implementation"
	StageReleaseNotes       = "release_notes"
	StageChat               = "chat"
	StageReport             = "report"
)

// Outcome enum, mirroring api/internal/constants/agent.go.
const (
	OutcomeOutputSubmitted = "output_submitted"
	OutcomeQuestionAsked   = "question_asked"
	OutcomeNoActionNeeded  = "no_action_needed"
	OutcomeErrored         = "errored"
)

// Message kinds, mirroring api/internal/constants/message_kind.go.
const (
	MessageKindComment               = "comment"
	MessageKindBrainstormingQuestion = "brainstorming_question"
	MessageKindBrainstormingComplete = "brainstorming_complete"
	MessageKindDesign                = "design"
	MessageKindImplementationPlan    = "implementation_plan"
	MessageKindPullRequestPushed     = "pull_request_pushed"
	MessageKindImplementationDone    = "implementation_done"
	MessageKindReviewReply           = "review_reply"
)

// Mirrors constants.Efforts in api/internal/constants/agent.go. The value reaches the agent CLI, so nothing else may pass.
var Efforts = []string{"low", "medium", "high", "max"}

type Task struct {
	IdTask        int64
	IdRun         int64
	IdIssue       int64
	IdUserAgent   int64
	IdProject     int64
	IdIssuePublic int64
	Branch        string
	PrBranch      string
	WorktreePath  string
	IssueTitle    string
	IssueDesc     string
	Repo          AgentRunGitRepo
	// TrackerURL is where the agent's shell reaches the tracker; attachment links are built on it,
	// since the public address in a tool's url may not resolve inside the gateway's network.
	TrackerURL string

	OnStageSubmitted func()
	OnStageRejected  func()

	// Conversation is the whole issue thread oldest-first, the agent's own output
	// included. Never trim it to the current review round.
	Conversation []TaskMessage

	// ApprovedDesign / ApprovedImplPlan are the markdown bodies of the latest
	// approved design/implementation-plan messages, shipped in the
	// contextBundle so the agent doesn't re-fetch them each stage. Empty when
	// no such artifact exists yet.
	ApprovedDesign   string
	ApprovedImplPlan string

	IsShortWorkflow bool

	// ResumedAfter and IsRevision say why this attempt exists. ResumedWorktree
	// is set when the attempt reuses the run's existing worktree.
	ResumedAfter    string
	IsRevision      bool
	ResumedWorktree bool
	// HasNewFeedback is set when the conversation marks comments the previous attempt has not seen.
	HasNewFeedback bool

	// RejectedOutput is the markdown body of this stage's previous, rejected
	// attempt — shipped only when re-executing after rejection. Rendered with
	// an explicit "rejected, revise it" label; must never look approved.
	RejectedOutput string

	// ApprovedMockupRef is the reference (title or #N) of the mockup the user
	// picked when a design had multiple ```mockup blocks, so the agent
	// implements that variant instead of re-posting all of them. Empty when
	// none was chosen.
	ApprovedMockupRef string

	// Empty means the section is omitted entirely — which is also what an older
	// tracker (one that never sends the field) produces.
	Skills []Skill

	// Nil means the wiki sections are omitted entirely — which is also what an older
	// tracker (one that never sends the field) produces.
	Wiki *WikiContext

	WikiProposals []WikiProposal

	Release *ReleaseContext

	// Chat is set on a chat turn only.
	Chat *ChatContext
	// Report is set on a report turn only.
	Report *ReportContext
	// RunToken is the short-lived token the agent's MCP client authenticates with,
	// made for this attempt. The agent key never reaches the agent.
	RunToken string

	// AgentName and AgentEmail are the agent's identity in the tracker, which its commits carry.
	AgentName  string
	AgentEmail string

	// Stage selects which instruction block the prompt template uses.
	Stage string

	// AttemptNo is the per-stage attempt counter (1 for the first attempt, 2
	// after a Continue, etc.), surfaced so the model knows it's revising
	// based on user feedback.
	AttemptNo int

	// Environment is nil when no environment was prepared for the stage.
	Environment *AgentEnvironment

	// PlannedEnvironment tells a planning stage what the implementation gets; nil when nothing is declared.
	PlannedEnvironment *AgentEnvironment

	// MaxTurns is the per-stage hard cap on agent turns/iterations enforced
	// by the underlying runtime. Zero means "not set".
	MaxTurns int

	Effort string

	// IsEffortConfirmed is set when the tracker knows the model has the effort level.
	IsEffortConfirmed bool

	RequestedModel string

	Model Model

	// Vocab is the per-adapter tool dictionary for the prompt's ALLOWED /
	// FORBIDDEN lists. Tool names belong to the harness, not the model —
	// goose driving Claude still calls goose's tools — so each adapter sets
	// its own vocab before RenderPrompt. Zero value falls back to
	// ToolVocabClaudeCode.
	Vocab ToolVocab
}

type ReleaseContext struct {
	Name       string
	Tag        string
	Sections   []ReleaseSection
	OpenIssues []ReleaseIssue
}

type ReleaseSection struct {
	Name   string
	Issues []ReleaseIssue
}

type ReleaseIssue struct {
	IdIssuePublic int64
	Title         string
}

type WikiContext struct {
	Pages     []WikiPage
	Index     []WikiIndexEntry
	IndexMore int
}

type WikiPage struct {
	Slug    string
	Title   string
	Version int
	Reason  string
	Body    string
}

type WikiProposal struct {
	Kind   string
	Slug   string
	Title  string
	Parent string
	Reason string
}

type WikiIndexEntry struct {
	Slug      string
	Title     string
	Summary   string
	OverLimit bool
}

type Skill struct {
	Name    string
	Content string
}

type TaskMessage struct {
	CreatorName string
	CreatedAt   string
	Kind        string
	Message     string
	// Reference identifies an issue message in the prompt header, and for an anchored comment
	// the text it reacts to, e.g. ` · #13 · on #12 "step 2"`. Empty for chat messages.
	Reference string
	// IsNew marks a person's comment written after the previous attempt of the stage was dispatched.
	IsNew bool
}

type RunStatus struct {
	State string
	Error string
}

// RunStats are usage counters for one stage attempt. The agent can report
// these via the `complete_stage` MCP tool but in practice doesn't, so the
// adapter measures them from subprocess output (tool-call events, the CLI's
// final `result` token usage) plus wall-clock duration, reported via /stats
// after Run.
type RunStats struct {
	TokensUsed       int
	DurationMs       int
	ToolCallsCount   int
	InputTokens      int
	OutputTokens     int
	CacheReadTokens  int
	CacheWriteTokens int
	CostUsd          *float64
	CostEstimated    bool
}

// Agent is implemented by each adapter (Claude Code, Goose). Each Run is
// a short-lived subprocess executing ONE stage attempt; it reports
// completion by calling the `complete_stage` MCP tool from inside the
// process. If the subprocess errors out, the orchestrator posts a final
// complete_stage with outcome=errored on its behalf.
type Agent interface {
	Run(ctx context.Context, task Task) (RunStats, error)
	Cancel(ctx context.Context, runID RunID) error
}

// IsConversation tells whether the task answers a user in a private conversation: it only reads and
// leaves nothing on the gateway host.
func (t Task) IsConversation() bool {
	return t.Stage == StageChat || t.Stage == StageReport
}

// AgentGitToken is the git token the agent process gets: none in a conversation, which
// must not push.
func (t Task) AgentGitToken() string {
	if t.IsConversation() {
		return ""
	}
	return t.Repo.Token
}

// GitIdentityEnv makes the agent's commits carry its tracker identity. Git puts it above any
// git config, so the agent neither has to make an identity up nor picks up a leftover one.
func (t Task) GitIdentityEnv() []string {
	if t.AgentName == "" {
		return nil
	}
	return []string{
		"GIT_AUTHOR_NAME=" + t.AgentName,
		"GIT_AUTHOR_EMAIL=" + t.AgentEmail,
		"GIT_COMMITTER_NAME=" + t.AgentName,
		"GIT_COMMITTER_EMAIL=" + t.AgentEmail,
	}
}

func (t Task) ReportStageSubmitted() {
	if t.OnStageSubmitted != nil {
		t.OnStageSubmitted()
	}
}

// ReportStageRejected takes ReportStageSubmitted back: the tracker refused the result.
func (t Task) ReportStageRejected() {
	if t.OnStageRejected != nil {
		t.OnStageRejected()
	}
}
