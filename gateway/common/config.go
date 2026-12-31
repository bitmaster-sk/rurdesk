package common

import (
	"encoding/hex"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// defaultStateDir is the volume both gateway images declare for runtime state.
const defaultStateDir = "/var/lib/gateway"

// defaultToolsDir is outside every volume, so a recreated container starts with no tools.
const defaultToolsDir = "/opt/rurdesk-tools"

// Tracker endpoint paths are fixed by the tracker's routing, so only the base
// URL is configured via TRACKER_URL and these are appended.
const (
	trackerMCPPath = "/mcp/sse"
	trackerAPIPath = "/api/private"
)

type Config struct {
	// TrackerURL is TRACKER_URL, the address the gateway reaches the tracker at.
	// TrackerMCPUrl / TrackerAPIUrl are derived from it + the fixed paths above.
	TrackerURL         string
	TrackerMCPUrl      string
	TrackerAPIUrl      string
	AgentApiKey        string
	WebhookSecret      []byte
	ListenPort         int
	MaxOutputLineBytes int
	AdapterType        string
	LogLevel           string
	WorkspaceBase      string
	// StateDir holds state.json and the agent environment; empty means neither is used.
	StateDir string
	// ToolsDir holds what the agent environment installs.
	ToolsDir      string
	Models        ModelCatalog
	MaxTurnsLimit int
	// WorktreeRetention is how long an idle run worktree stays on disk;
	// UnpushedBranchRetention how long a local branch with commits that are on
	// no remote outlives its worktree.
	WorktreeRetention       time.Duration
	UnpushedBranchRetention time.Duration
	ThinkingLimits          ThinkingLimits
	ClaudeCode              *ClaudeCodeConfig
	Goose                   *GooseConfig
}

// ClaudeCodeConfig configures the Claude Code CLI adapter, which authenticates
// with an optional CLAUDE_CODE_OAUTH_TOKEN or a `/login` stored in the mounted
// ~/.claude volume. ANTHROPIC_API_KEY is deliberately not read here and is
// scrubbed from the child env by the adapter — if set it would take precedence
// over both and silently switch the billed account.
type ClaudeCodeConfig struct {
	// OAuthToken is an optional Console API key or subscription token.
	// Empty means rely on the mounted login creds.
	OAuthToken string
	// ThinkingDisplay is passed as --thinking-display (summarized | omitted);
	// empty omits the flag. Without summarized the CLI streams no thinking text.
	ThinkingDisplay string
	// StopHookBlockCap limits how often the Stop hook sends the agent back.
	StopHookBlockCap int
}

const DefaultClaudeThinkingDisplay = "summarized"

// claudeThinkingDisplay reads CLAUDE_THINKING_DISPLAY: unset means the
// default, set but empty omits the flag.
func claudeThinkingDisplay() (string, error) {
	display, isSet := os.LookupEnv("CLAUDE_THINKING_DISPLAY")
	if !isSet {
		return DefaultClaudeThinkingDisplay, nil
	}
	switch display {
	case "", "summarized", "omitted":
		return display, nil
	}
	return "", fmt.Errorf("CLAUDE_THINKING_DISPLAY must be summarized, omitted or empty, got %q", display)
}

// GooseConfig configures the Goose adapter. Unlike claude, Goose authenticates
// with a per-token API key (BYOK), read from the environment and passed
// through to the child process. The provider of the run's model selects which
// one Goose drives (anthropic / google / ollama / openai); the matching key
// (ANTHROPIC_API_KEY / GOOGLE_API_KEY) or OLLAMA_HOST must be set. Not
// pre-validated here — it fails clearly at first invocation if the chosen
// provider's credential is missing.
type GooseConfig struct {
	// AnthropicAPIKey / GoogleAPIKey / OllamaHost are provider credentials
	// passed through to the child env; only the one matching the provider is used.
	AnthropicAPIKey string
	GoogleAPIKey    string
	OllamaHost      string

	// DefaultExtensionTimeoutSeconds is how long one tool call (e.g. a shell
	// command) may run before goose kills it.
	DefaultExtensionTimeoutSeconds int
	// StopHookBlockCap is how many times the Stop hook may send the agent back
	// to call complete_stage before goose ends the run.
	StopHookBlockCap int
}

var ignoredRepoEnv = []string{"REPO_URL", "GIT_ACCESS_TOKEN", "REPO_BRANCH_BASE"}

func IgnoredRepoEnv() []string {
	var set []string
	for _, name := range ignoredRepoEnv {
		if os.Getenv(name) != "" {
			set = append(set, name)
		}
	}
	return set
}

func LoadConfig(adapterType string) (*Config, error) {
	trackerURL := strings.TrimRight(os.Getenv("TRACKER_URL"), "/")
	agentApiKey := os.Getenv("GATEWAY_TO_TRACKER_TOKEN")
	webhookSecretHex := os.Getenv("TRACKER_TO_GATEWAY_TOKEN")

	var missing []string
	for _, v := range []struct{ name, val string }{
		{"TRACKER_URL", trackerURL},
		{"GATEWAY_TO_TRACKER_TOKEN", agentApiKey},
		{"TRACKER_TO_GATEWAY_TOKEN", webhookSecretHex},
	} {
		if v.val == "" {
			missing = append(missing, v.name)
		}
	}
	if len(missing) > 0 {
		return nil, fmt.Errorf("missing required env vars: %s", strings.Join(missing, ", "))
	}

	webhookSecret, err := hex.DecodeString(webhookSecretHex)
	if err != nil {
		return nil, fmt.Errorf("decoding TRACKER_TO_GATEWAY_TOKEN: %w", err)
	}

	listenPort := envInt("LISTEN_PORT", 9090)
	logLevel := envOrDefault("LOG_LEVEL", "info")
	workspaceBase := envOrDefault("WORKSPACE_BASE", "/worktrees")
	maxOutputLineBytes := envInt("MAX_OUTPUT_LINE_MB", 0) * 1024 * 1024
	models, err := parseModelCatalog(adapterType, os.Getenv("MODELS"), os.Getenv("MODEL_DEFAULT"))
	if err != nil {
		return nil, err
	}
	worktreeRetention, err := envDays("WORKTREE_RETENTION_DAYS", defaultWorktreeRetentionDays)
	if err != nil {
		return nil, err
	}
	unpushedBranchRetention, err := envDays("UNPUSHED_BRANCH_RETENTION_DAYS", defaultUnpushedBranchRetentionDays)
	if err != nil {
		return nil, err
	}
	thinkingLimits, err := loadThinkingLimits()
	if err != nil {
		return nil, err
	}
	cfg := &Config{
		TrackerURL:              trackerURL,
		TrackerMCPUrl:           trackerURL + trackerMCPPath,
		TrackerAPIUrl:           trackerURL + trackerAPIPath,
		AgentApiKey:             agentApiKey,
		WebhookSecret:           webhookSecret,
		ListenPort:              listenPort,
		MaxOutputLineBytes:      maxOutputLineBytes,
		AdapterType:             adapterType,
		LogLevel:                logLevel,
		WorkspaceBase:           workspaceBase,
		StateDir:                defaultStateDir,
		ToolsDir:                defaultToolsDir,
		Models:                  models,
		MaxTurnsLimit:           envInt("MAX_TURNS_LIMIT", 0),
		WorktreeRetention:       worktreeRetention,
		UnpushedBranchRetention: unpushedBranchRetention,
		ThinkingLimits:          thinkingLimits,
	}

	switch adapterType {
	case "claude-code":
		// Mounted ~/.claude creds, optionally overridden
		// by CLAUDE_CODE_OAUTH_TOKEN. No API key is read or required — the CLI
		// fails hard at first invocation if no usable credential is present.
		thinkingDisplay, err := claudeThinkingDisplay()
		if err != nil {
			return nil, err
		}
		cfg.ClaudeCode = &ClaudeCodeConfig{
			OAuthToken:       os.Getenv("CLAUDE_CODE_OAUTH_TOKEN"),
			ThinkingDisplay:  thinkingDisplay,
			StopHookBlockCap: envInt("CLAUDE_CODE_STOP_HOOK_BLOCK_CAP", 3),
		}
	case "goose":
		// BYOK: the API key (or OLLAMA_HOST) is passed through to the goose
		// subprocess.
		cfg.Goose = &GooseConfig{
			AnthropicAPIKey:                os.Getenv("ANTHROPIC_API_KEY"),
			GoogleAPIKey:                   os.Getenv("GOOGLE_API_KEY"),
			OllamaHost:                     os.Getenv("OLLAMA_HOST"),
			DefaultExtensionTimeoutSeconds: envInt("GOOSE_DEFAULT_EXTENSION_TIMEOUT", 1800),
			StopHookBlockCap:               envInt("GOOSE_STOP_HOOK_BLOCK_CAP", 3),
		}
	default:
		return nil, fmt.Errorf("unknown adapter type: %q (must be 'claude-code' or 'goose')", adapterType)
	}

	return cfg, nil
}

func envOrDefault(key, defaultVal string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return defaultVal
}

const (
	defaultWorktreeRetentionDays       = 7
	defaultUnpushedBranchRetentionDays = 30
)

// envDays returns defaultDays when key is unset and fails on anything but a
// whole number of days of at least 1.
func envDays(key string, defaultDays int) (time.Duration, error) {
	days := defaultDays
	if val := os.Getenv(key); val != "" {
		parsed, err := strconv.Atoi(val)
		if err != nil {
			return 0, fmt.Errorf("%s must be a whole number of days, got %q", key, val)
		}
		days = parsed
	}
	if days < 1 {
		return 0, fmt.Errorf("%s must be at least 1, got %d", key, days)
	}
	return time.Duration(days) * 24 * time.Hour, nil
}

const (
	defaultThinkingCommandMaxKb = 16
	defaultThinkingBatchMaxKb   = 256
	// Matches the upper bound of the tracker's agent.thinking_max_kb budget.
	maxThinkingKb = 10240
)

func loadThinkingLimits() (ThinkingLimits, error) {
	commandKb, err := envKb("THINKING_COMMAND_MAX_KB", defaultThinkingCommandMaxKb)
	if err != nil {
		return ThinkingLimits{}, err
	}
	batchKb, err := envKb("THINKING_BATCH_MAX_KB", defaultThinkingBatchMaxKb)
	if err != nil {
		return ThinkingLimits{}, err
	}
	if batchKb < commandKb {
		return ThinkingLimits{}, fmt.Errorf("THINKING_BATCH_MAX_KB (%d) must not be below THINKING_COMMAND_MAX_KB (%d)", batchKb, commandKb)
	}
	return ThinkingLimits{CommandMaxBytes: commandKb * 1024, BatchMaxBytes: batchKb * 1024}, nil
}

// envKb returns defaultKb when key is unset and fails on anything but a whole
// number of KB between 1 and maxThinkingKb.
func envKb(key string, defaultKb int) (int, error) {
	val := os.Getenv(key)
	if val == "" {
		return defaultKb, nil
	}
	kb, err := strconv.Atoi(val)
	if err != nil {
		return 0, fmt.Errorf("%s must be a whole number of KB, got %q", key, val)
	}
	if kb < 1 || kb > maxThinkingKb {
		return 0, fmt.Errorf("%s must be between 1 and %d, got %d", key, maxThinkingKb, kb)
	}
	return kb, nil
}

func envInt(key string, defaultVal int) int {
	if val := os.Getenv(key); val != "" {
		if parsed, err := strconv.Atoi(val); err == nil {
			return parsed
		}
	}
	return defaultVal
}
