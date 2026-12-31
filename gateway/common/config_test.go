package common

import (
	"os"
	"strings"
	"testing"
	"time"
)

// setBaseEnv sets the required base env vars so adapter-specific tests can
// focus on their own branch.
func setBaseEnv(t *testing.T) {
	t.Helper()
	t.Setenv("TRACKER_URL", "http://rurdesk.proxy")
	t.Setenv("GATEWAY_TO_TRACKER_TOKEN", "botkey")
	t.Setenv("TRACKER_TO_GATEWAY_TOKEN", "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff")
	t.Setenv("MODELS", "openai/kimi")
	t.Setenv("MODEL_DEFAULT", "")
	t.Setenv("MAX_TURNS_LIMIT", "")
	t.Setenv("WORKTREE_RETENTION_DAYS", "")
	t.Setenv("UNPUSHED_BRANCH_RETENTION_DAYS", "")
	t.Setenv("THINKING_COMMAND_MAX_KB", "")
	t.Setenv("THINKING_BATCH_MAX_KB", "")
}

func TestLoadConfigClaudeCodeNoAPIKeyRequired(t *testing.T) {
	setBaseEnv(t)
	// Explicitly ensure no claude-specific vars leak in from the host.
	t.Setenv("CLAUDE_CODE_OAUTH_TOKEN", "")
	t.Setenv("MODELS", "sonnet")

	cfg, err := LoadConfig("claude-code")
	if err != nil {
		t.Fatalf("LoadConfig(claude-code) returned error: %v", err)
	}
	if cfg.ClaudeCode == nil {
		t.Fatal("ClaudeCode config is nil")
	}
	if cfg.ClaudeCode.OAuthToken != "" {
		t.Errorf("OAuthToken = %q, want empty", cfg.ClaudeCode.OAuthToken)
	}
}

// TestLoadConfigDerivesTrackerURLs verifies TRACKER_URL is joined with the
// fixed endpoint paths and a trailing slash is trimmed to avoid a double slash.
func TestLoadConfigDerivesTrackerURLs(t *testing.T) {
	setBaseEnv(t)
	t.Setenv("TRACKER_URL", "http://rurdesk.proxy/") // trailing slash on purpose

	cfg, err := LoadConfig("goose")
	if err != nil {
		t.Fatalf("LoadConfig: %v", err)
	}
	if got, want := cfg.TrackerMCPUrl, "http://rurdesk.proxy/mcp/sse"; got != want {
		t.Errorf("TrackerMCPUrl = %q, want %q", got, want)
	}
	if got, want := cfg.TrackerAPIUrl, "http://rurdesk.proxy/api/private"; got != want {
		t.Errorf("TrackerAPIUrl = %q, want %q", got, want)
	}
}

// TestLoadConfigMissingTrackerURL verifies TRACKER_URL is required.
func TestLoadConfigMissingTrackerURL(t *testing.T) {
	setBaseEnv(t)
	t.Setenv("TRACKER_URL", "")

	if _, err := LoadConfig("goose"); err == nil || !strings.Contains(err.Error(), "TRACKER_URL") {
		t.Fatalf("expected missing-TRACKER_URL error, got %v", err)
	}
}

func TestLoadConfigClaudeCodeOAuthTokenFlowsThrough(t *testing.T) {
	setBaseEnv(t)
	t.Setenv("CLAUDE_CODE_OAUTH_TOKEN", "sk-oauth-token")

	cfg, err := LoadConfig("claude-code")
	if err != nil {
		t.Fatalf("LoadConfig(claude-code) returned error: %v", err)
	}
	if cfg.ClaudeCode.OAuthToken != "sk-oauth-token" {
		t.Errorf("OAuthToken = %q, want sk-oauth-token", cfg.ClaudeCode.OAuthToken)
	}
}

func TestLoadConfigClaudeThinkingDisplay(t *testing.T) {
	for _, tt := range []struct {
		name        string
		value       string
		isSet       bool
		want        string
		wantErrText string
	}{
		{name: "unset defaults to summarized", want: "summarized"},
		{name: "empty omits the flag", value: "", isSet: true, want: ""},
		{name: "omitted", value: "omitted", isSet: true, want: "omitted"},
		{name: "unknown value", value: "loud", isSet: true, wantErrText: "CLAUDE_THINKING_DISPLAY"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			setBaseEnv(t)
			t.Setenv("MODELS", "sonnet")
			t.Setenv("CLAUDE_THINKING_DISPLAY", tt.value)
			if !tt.isSet {
				if err := os.Unsetenv("CLAUDE_THINKING_DISPLAY"); err != nil {
					t.Fatal(err)
				}
			}

			cfg, err := LoadConfig("claude-code")
			if tt.wantErrText != "" {
				if err == nil || !strings.Contains(err.Error(), tt.wantErrText) {
					t.Fatalf("err = %v, want one naming %s", err, tt.wantErrText)
				}
				return
			}
			if err != nil {
				t.Fatalf("LoadConfig: %v", err)
			}
			if cfg.ClaudeCode.ThinkingDisplay != tt.want {
				t.Errorf("ThinkingDisplay = %q, want %q", cfg.ClaudeCode.ThinkingDisplay, tt.want)
			}
		})
	}
}

func TestLoadConfigReadsTheModelCatalog(t *testing.T) {
	setBaseEnv(t)
	t.Setenv("MODELS", "openai/kimi-k2.7-code,ollama/qwen3:8b")
	t.Setenv("MODEL_DEFAULT", "ollama/qwen3:8b")

	cfg, err := LoadConfig("goose")
	if err != nil {
		t.Fatalf("LoadConfig(goose) returned error: %v", err)
	}
	if got := cfg.Models.Ids(); len(got) != 2 || got[0] != "openai/kimi-k2.7-code" || got[1] != "ollama/qwen3:8b" {
		t.Errorf("Models = %v", got)
	}
	if cfg.Models.Default != (Model{Provider: "ollama", Name: "qwen3:8b"}) {
		t.Errorf("Default = %+v", cfg.Models.Default)
	}
}

func TestLoadConfigRefusesToStartWithoutModels(t *testing.T) {
	setBaseEnv(t)
	t.Setenv("MODELS", "")

	if _, err := LoadConfig("goose"); err == nil || !strings.Contains(err.Error(), "MODELS") {
		t.Fatalf("expected a MODELS error, got %v", err)
	}
}

func TestLoadConfigRefusesADefaultOutsideTheList(t *testing.T) {
	setBaseEnv(t)
	t.Setenv("MODEL_DEFAULT", "openai/opus")

	if _, err := LoadConfig("goose"); err == nil || !strings.Contains(err.Error(), "MODEL_DEFAULT") {
		t.Fatalf("expected a MODEL_DEFAULT error, got %v", err)
	}
}

func TestLoadConfigMaxTurnsLimit(t *testing.T) {
	setBaseEnv(t)

	cfg, err := LoadConfig("goose")
	if err != nil {
		t.Fatalf("LoadConfig: %v", err)
	}
	if cfg.MaxTurnsLimit != 0 {
		t.Errorf("MaxTurnsLimit = %d, want 0 (no limit) when unset", cfg.MaxTurnsLimit)
	}

	t.Setenv("MAX_TURNS_LIMIT", "600")
	cfg, err = LoadConfig("goose")
	if err != nil {
		t.Fatalf("LoadConfig: %v", err)
	}
	if cfg.MaxTurnsLimit != 600 {
		t.Errorf("MaxTurnsLimit = %d, want 600", cfg.MaxTurnsLimit)
	}
}

func TestLoadConfigUnknownAdapterErrorListsAll(t *testing.T) {
	setBaseEnv(t)
	_, err := LoadConfig("bogus")
	if err == nil {
		t.Fatal("expected error for unknown adapter")
	}
	for _, want := range []string{"claude-code", "goose"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not mention %q", err.Error(), want)
		}
	}
}

func TestLoadConfigGooseCredentialsFlowThrough(t *testing.T) {
	setBaseEnv(t)
	t.Setenv("ANTHROPIC_API_KEY", "sk-ant-xyz")
	t.Setenv("GOOGLE_API_KEY", "g-key")
	t.Setenv("OLLAMA_HOST", "http://gpu-box:11434")

	cfg, err := LoadConfig("goose")
	if err != nil {
		t.Fatalf("LoadConfig(goose) returned error: %v", err)
	}
	g := cfg.Goose
	if g.AnthropicAPIKey != "sk-ant-xyz" {
		t.Errorf("AnthropicAPIKey = %q", g.AnthropicAPIKey)
	}
	if g.GoogleAPIKey != "g-key" {
		t.Errorf("GoogleAPIKey = %q", g.GoogleAPIKey)
	}
	if g.OllamaHost != "http://gpu-box:11434" {
		t.Errorf("OllamaHost = %q", g.OllamaHost)
	}
}

func TestLoadConfigGooseRunLimits(t *testing.T) {
	t.Run("defaults when unset", func(t *testing.T) {
		setBaseEnv(t)

		cfg, err := LoadConfig("goose")
		if err != nil {
			t.Fatalf("LoadConfig(goose) returned error: %v", err)
		}
		if cfg.Goose.DefaultExtensionTimeoutSeconds != 1800 || cfg.Goose.StopHookBlockCap != 3 {
			t.Errorf("DefaultExtensionTimeoutSeconds = %d, StopHookBlockCap = %d, want 1800 and 3", cfg.Goose.DefaultExtensionTimeoutSeconds, cfg.Goose.StopHookBlockCap)
		}
	})
	t.Run("env overrides", func(t *testing.T) {
		setBaseEnv(t)
		t.Setenv("GOOSE_DEFAULT_EXTENSION_TIMEOUT", "3600")
		t.Setenv("GOOSE_STOP_HOOK_BLOCK_CAP", "5")

		cfg, err := LoadConfig("goose")
		if err != nil {
			t.Fatalf("LoadConfig(goose) returned error: %v", err)
		}
		if cfg.Goose.DefaultExtensionTimeoutSeconds != 3600 || cfg.Goose.StopHookBlockCap != 5 {
			t.Errorf("DefaultExtensionTimeoutSeconds = %d, StopHookBlockCap = %d, want 3600 and 5", cfg.Goose.DefaultExtensionTimeoutSeconds, cfg.Goose.StopHookBlockCap)
		}
	})
}

func TestLoadConfigClaudeStopHookBlockCap(t *testing.T) {
	for value, want := range map[string]int{"": 3, "5": 5} {
		setBaseEnv(t)
		t.Setenv("CLAUDE_CODE_STOP_HOOK_BLOCK_CAP", value)

		cfg, err := LoadConfig("claude-code")
		if err != nil {
			t.Fatalf("LoadConfig(claude-code) returned error: %v", err)
		}
		if cfg.ClaudeCode.StopHookBlockCap != want {
			t.Errorf("StopHookBlockCap for %q = %d, want %d", value, cfg.ClaudeCode.StopHookBlockCap, want)
		}
	}
}

func TestIgnoredRepoEnv_ListsTheRepoVarsStillSet(t *testing.T) {
	t.Setenv("REPO_URL", "https://github.com/org/repo.git")
	t.Setenv("GIT_ACCESS_TOKEN", "")
	t.Setenv("REPO_BRANCH_BASE", "develop")

	got := IgnoredRepoEnv()

	if len(got) != 2 || got[0] != "REPO_URL" || got[1] != "REPO_BRANCH_BASE" {
		t.Errorf("IgnoredRepoEnv = %v, want [REPO_URL REPO_BRANCH_BASE]", got)
	}
}

func TestLoadConfig_RetentionDays(t *testing.T) {
	retentionOf := map[string]func(cfg *Config) time.Duration{
		"WORKTREE_RETENTION_DAYS":        func(cfg *Config) time.Duration { return cfg.WorktreeRetention },
		"UNPUSHED_BRANCH_RETENTION_DAYS": func(cfg *Config) time.Duration { return cfg.UnpushedBranchRetention },
	}
	defaults := map[string]time.Duration{
		"WORKTREE_RETENTION_DAYS":        7 * 24 * time.Hour,
		"UNPUSHED_BRANCH_RETENTION_DAYS": 30 * 24 * time.Hour,
	}
	for key, retention := range retentionOf {
		cases := []struct {
			value   string
			want    time.Duration
			wantErr string
		}{
			{value: "", want: defaults[key]},
			{value: "3", want: 72 * time.Hour},
			{value: "0", wantErr: key + " must be at least 1"},
			{value: "abc", wantErr: key + " must be a whole number of days"},
		}
		for _, testCase := range cases {
			t.Run(key+"="+testCase.value, func(t *testing.T) {
				setBaseEnv(t)
				t.Setenv(key, testCase.value)

				cfg, err := LoadConfig("goose")
				if testCase.wantErr != "" {
					if err == nil || !strings.Contains(err.Error(), testCase.wantErr) {
						t.Fatalf("LoadConfig error = %v, want %q", err, testCase.wantErr)
					}
					return
				}
				if err != nil {
					t.Fatalf("LoadConfig: %v", err)
				}
				if got := retention(cfg); got != testCase.want {
					t.Errorf("%s = %v, want %v", key, got, testCase.want)
				}
			})
		}
	}
}

func TestLoadConfig_ThinkingLimits(t *testing.T) {
	cases := []struct {
		name       string
		commandKb  string
		batchKb    string
		want       ThinkingLimits
		wantErrKey string
	}{
		{name: "defaults", want: ThinkingLimits{CommandMaxBytes: 16 * 1024, BatchMaxBytes: 256 * 1024}},
		{name: "custom", commandKb: "32", batchKb: "512", want: ThinkingLimits{CommandMaxBytes: 32 * 1024, BatchMaxBytes: 512 * 1024}},
		{name: "upper bound", commandKb: "10240", batchKb: "10240", want: ThinkingLimits{CommandMaxBytes: 10240 * 1024, BatchMaxBytes: 10240 * 1024}},
		{name: "command not a number", commandKb: "abc", wantErrKey: "THINKING_COMMAND_MAX_KB"},
		{name: "command zero", commandKb: "0", wantErrKey: "THINKING_COMMAND_MAX_KB"},
		{name: "command too big", commandKb: "10241", wantErrKey: "THINKING_COMMAND_MAX_KB"},
		{name: "batch not a number", batchKb: "1.5", wantErrKey: "THINKING_BATCH_MAX_KB"},
		{name: "batch zero", batchKb: "0", wantErrKey: "THINKING_BATCH_MAX_KB"},
		{name: "batch too big", batchKb: "10241", wantErrKey: "THINKING_BATCH_MAX_KB"},
		{name: "batch below command", commandKb: "64", batchKb: "32", wantErrKey: "THINKING_BATCH_MAX_KB"},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			setBaseEnv(t)
			t.Setenv("THINKING_COMMAND_MAX_KB", testCase.commandKb)
			t.Setenv("THINKING_BATCH_MAX_KB", testCase.batchKb)

			cfg, err := LoadConfig("goose")
			if testCase.wantErrKey != "" {
				if err == nil || !strings.Contains(err.Error(), testCase.wantErrKey) {
					t.Fatalf("LoadConfig error = %v, want one naming %s", err, testCase.wantErrKey)
				}
				return
			}
			if err != nil {
				t.Fatalf("LoadConfig: %v", err)
			}
			if cfg.ThinkingLimits != testCase.want {
				t.Errorf("ThinkingLimits = %+v, want %+v", cfg.ThinkingLimits, testCase.want)
			}
		})
	}
}
