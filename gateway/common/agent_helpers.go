package common

import (
	"fmt"
	"os"
	"slices"
	"strings"
)

// MCPURLForStage picks the right MCP endpoint for the stage: a chat turn gets
// the read-only /mcp/chat/sse, a report turn /mcp/report/sse, other non-implementation stages the restricted
// /mcp/plan/sse subset, implementation the full /mcp/sse. The base URL is
// expected to end in /mcp/sse.
func MCPURLForStage(baseURL, stage string) string {
	if stage == StageChat {
		return strings.Replace(baseURL, "/mcp/sse", "/mcp/chat/sse", 1)
	}
	if stage == StageReport {
		return strings.Replace(baseURL, "/mcp/sse", "/mcp/report/sse", 1)
	}
	if stage != StageImplementation {
		return strings.Replace(baseURL, "/mcp/sse", "/mcp/plan/sse", 1)
	}
	return baseURL
}

// ToStreamableHTTP converts a tracker MCP SSE URL to its streamable-HTTP path
// (".../sse" → ".../http"); other URLs pass through. Both adapters use it:
// goose ≥ v1.30 dropped SSE, and over SSE the claude CLI posts to the message
// URL the tracker advertises (built from PUBLIC_BASE_URL), which the gateway
// may not reach.
func ToStreamableHTTP(mcpURL string) string {
	if strings.HasSuffix(mcpURL, "/sse") {
		return strings.TrimSuffix(mcpURL, "/sse") + "/http"
	}
	return mcpURL
}

// SessionUUID returns a deterministic, CLI-acceptable v4 UUID derived from
// (run, stage, attempt). The Claude CLI requires a UUID-shaped --session-id;
// mapping each tuple to a unique value keeps a retry from colliding with the
// attempt before it, which the CLI would otherwise resume instead of starting
// clean. Layout:
// 0000…-SA00-<12-hex idRun>, S = stage code, A = attempt nibble (0..9, capped).
func SessionUUID(idRun int64, stage string, attemptNo int) string {
	stageCode := stageCodeHex(stage)
	if attemptNo < 0 {
		attemptNo = 0
	}
	if attemptNo > 9 {
		attemptNo = 9
	}
	return fmt.Sprintf("00000000-0000-4000-8%s%d0-%012d",
		stageCode, attemptNo, idRun)
}

// TaskSessionUUID is the --session-id of the task's CLI process. A conversation turn derives it from
// idTask rather than the attempt, which is capped at 9.
func TaskSessionUUID(task Task) string {
	if task.IsConversation() {
		return fmt.Sprintf("00000000-0000-4000-8600-%012d", task.IdTask)
	}
	return SessionUUID(task.IdRun, task.Stage, task.AttemptNo)
}

func stageCodeHex(stage string) string {
	switch stage {
	case StageBrainstorming:
		return "1"
	case StageDesign:
		return "2"
	case StageImplementationPlan:
		return "3"
	case StageImplementation:
		return "4"
	case StageReleaseNotes:
		return "5"
	default:
		return "0"
	}
}

const TrackerRunHeader = "X-Rurdesk-Run"

// agentEnvSecrets are gateway secrets no agent process may inherit: the agent
// key, the webhook secret and a git token the gateway itself was given.
var agentEnvSecrets = []string{"GATEWAY_TO_TRACKER_TOKEN", "TRACKER_TO_GATEWAY_TOKEN", gitTokenEnvName}

// WorktreeEnvName names the run's worktree in the agent env. The pre-push hook
// rejects a push from any other checkout, e.g. the main clone next to it.
const WorktreeEnvName = "RURDESK_WORKTREE"

// ToolPathEnvName repeats the PATH of the prepared environment for login shells, whose /etc/profile resets PATH.
const ToolPathEnvName = "RURDESK_TOOL_PATH"

// AgentEnv is the base env of an agent process: base without the gateway
// secrets, plus the git token of the run when there is one and the run's
// worktree path. A chat passes no git token, so its agent cannot push. A prepared environment
// replaces PATH and adds its variables, but never overrides one the gateway has.
func AgentEnv(base []string, gitToken, worktreePath string, environment *AgentEnvironment) []string {
	env := make([]string, 0, len(base)+2)
	gatewayNames := make(map[string]bool, len(base))
	for _, entry := range base {
		name, _, _ := strings.Cut(entry, "=")
		gatewayNames[name] = true
		if slices.Contains(agentEnvSecrets, name) || (environment != nil && name == "PATH") {
			continue
		}
		env = append(env, entry)
	}
	if environment != nil {
		env = append(env, "PATH="+environment.Path, ToolPathEnvName+"="+environment.Path)
		for _, entry := range environment.Vars {
			if name, _, _ := strings.Cut(entry, "="); !gatewayNames[name] {
				env = append(env, entry)
			}
		}
	}
	if gitToken != "" {
		env = append(env, GitTokenEnv(gitToken))
	}
	if worktreePath != "" {
		env = append(env, WorktreeEnvName+"="+worktreePath)
	}
	return env
}

// StageTempDir creates a fresh directory for one stage process, used as its TMPDIR: attachments the
// agent downloads or prepares live there and never in the worktree. cleanup removes it.
func StageTempDir(idTask int64) (dir string, cleanup func(), err error) {
	dir, err = os.MkdirTemp("", fmt.Sprintf("rurdesk-stage-%d-", idTask))
	if err != nil {
		return "", nil, fmt.Errorf("creating stage temp dir: %w", err)
	}
	return dir, func() { _ = os.RemoveAll(dir) }, nil
}
