package mcp

// Stage controls which tools a register function exposes. Implement stage sees everything; plan and
// chat connections get the read tools plus the few writes each register function allows them, which
// bounds a misbehaving model by tool surface, not by prompt compliance.
const (
	StageAll  = "all"
	StagePlan = "plan"
	StageChat = "chat"
)

// chatExcludedReads are read tools a chat turn's run scope refuses over REST; exposing them would only
// yield 403s. Write tools need no entry because allowsWrite(StageChat) is false.
var chatExcludedReads = []string{"get_my_issues", "list_track_records"}

// allowsWrite returns true when tools that mutate tracker state should be
// registered for the given stage. Read-only tools are always registered.
func allowsWrite(stage string) bool {
	return stage == StageAll
}
