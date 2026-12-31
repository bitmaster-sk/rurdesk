package mcp

// Stage controls which tools a register function exposes. Implement stage sees everything; plan,
// chat and report connections get the read tools plus the few writes each register function allows them, which
// bounds a misbehaving model by tool surface, not by prompt compliance.
const (
	StageAll    = "all"
	StagePlan   = "plan"
	StageChat   = "chat"
	StageReport = "report"
)

// isConversation tells whether the stage answers a user in a conversation, i.e. with a run token.
func isConversation(stage string) bool {
	return stage == StageChat || stage == StageReport
}

// conversationExcludedReads are read tools the run scope of a conversation turn refuses over REST; exposing them would only
// yield 403s. Write tools need no entry because allowsWrite is false.
var conversationExcludedReads = []string{"get_my_issues", "list_track_records"}

// allowsWrite returns true when tools that mutate tracker state should be
// registered for the given stage. Read-only tools are always registered.
func allowsWrite(stage string) bool {
	return stage == StageAll
}
