package goose

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/bitmaster-sk/rurdesk/gateway/common"
	"github.com/bitmaster-sk/rurdesk/gateway/goose/entity"
	"github.com/rs/zerolog/log"
)

const defaultGooseBinary = "goose"

// stageMarkerEnv must match the variable the rurdesk-guard hooks read.
const stageMarkerEnv = "RURDESK_STAGE_MARKER"

func stageMarkerPath(idTask int64) string {
	return filepath.Join(os.TempDir(), fmt.Sprintf("rurdesk-stage-%d.submitted", idTask))
}

// GooseAdapter implements common.Agent by driving Block's Goose agent
// (`goose run`, a pinned Rust binary) headlessly. Unlike the claude adapter it
// authenticates with a per-token API key (BYOK): the provider of the run's
// model is passed as GOOSE_PROVIDER, and the matching ANTHROPIC_API_KEY / GOOGLE_API_KEY /
// OLLAMA_HOST passes through to the child. The tracker MCP server can't be
// configured per-run on the command line (goose flags can't carry an auth
// header), so writeGooseConfig writes the stage-scoped URL and bearer token
// literally into ~/.config/goose/config.yaml before each run.
type GooseAdapter struct {
	cfg            *common.Config
	thinkingSender common.ThinkingSender
	sessions       *common.ProcessSessions
}

func NewGooseAdapter(cfg *common.Config, thinkingSender common.ThinkingSender) *GooseAdapter {
	return &GooseAdapter{
		cfg:            cfg,
		thinkingSender: thinkingSender,
		sessions:       common.NewProcessSessions(),
	}
}

// Only Ollama can be asked; the other providers are left to the tracker's models.dev snapshot.
func (a *GooseAdapter) ModelThinking(ctx context.Context, models []common.Model) (map[string]bool, []common.Model) {
	return ollamaThinkingByModel(ctx, a.cfg.Goose.OllamaHost, models)
}

func (a *GooseAdapter) Run(ctx context.Context, task common.Task) (common.RunStats, error) {
	stats := common.RunStats{}
	task.Vocab = common.ToolVocabGoose
	task.TrackerURL = a.cfg.TrackerURL
	prompt, err := common.RenderPrompt(task)
	if err != nil {
		return stats, fmt.Errorf("rendering prompt: %w", err)
	}

	// Stage-scoped tracker MCP endpoint, converted to the streamable-HTTP path
	// goose ≥ v1.30 requires (it dropped SSE remote extensions).
	mcpURL := common.ToStreamableHTTP(common.MCPURLForStage(a.cfg.TrackerMCPUrl, task.Stage))

	// Writes config.yaml with the stage URL + bearer token per run (not via
	// ${ENV} substitution, which goose doesn't apply to the extension uri).
	// The config path is shared, which is safe only because the orchestrator
	// runs one stage at a time.
	if _, err := writeGooseConfig(gooseConfigDir(), mcpURL, task.RunToken, task.IdRun, repoPluginDirs(task.WorktreePath)); err != nil {
		return stats, fmt.Errorf("writing goose config: %w", err)
	}

	provider, err := prepareProvider(gooseConfigDir(), task)
	if err != nil {
		return stats, err
	}

	stageMarker := stageMarkerPath(task.IdTask)
	if err := os.Remove(stageMarker); err != nil && !errors.Is(err, os.ErrNotExist) {
		return stats, fmt.Errorf("clearing stage marker: %w", err)
	}
	defer func() { _ = os.Remove(stageMarker) }()

	runCtx, cancel := context.WithCancel(ctx)
	session := &common.ProcessSession{Cancel: cancel}

	runIDKey := common.RunID(fmt.Sprintf("%d", task.IdRun))
	a.sessions.Add(runIDKey, session)
	defer func() {
		cancel()
		a.sessions.Remove(runIDKey)
	}()

	args := []string{
		"run",
		// Stateless cold-start per stage — no session file written or resumed.
		"--no-session",
		// Streaming NDJSON: goose emits one event per token/tool, letting the
		// gateway log the agent's thinking live instead of a final blob. The
		// stream aggregator (stream.go) coalesces the firehose into grouped log
		// lines; correctness rides on the exit code + the agent's complete_stage
		// MCP call.
		"--output-format", "stream-json",
		// Hard per-stage turn cap. --max-turns means "turns without user input";
		// in --no-session headless mode there's no user, so it's an enforced
		// ceiling.
		"--max-turns", fmt.Sprintf("%d", task.MaxTurns),
		// Provider override (also set via env; the flag wins and is explicit).
		"--provider", provider,
		"--model", task.Model.Name,
		"-i", "-",
	}

	// Every stage process gets its own TMPDIR for the attachments it downloads or prepares.
	stageTempDir, cleanupStageTempDir, err := common.StageTempDir(task.IdTask)
	if err != nil {
		return stats, err
	}
	defer cleanupStageTempDir()

	cmd := exec.CommandContext(runCtx, gooseBinary(), args...)
	killLeftovers := common.StopGracefully(cmd, common.ProcessKillGrace, stageTempDir)
	defer killLeftovers()
	cmd.Dir = task.WorktreePath
	cmd.Env = childEnv(a.cfg.Goose, provider, task.Effort, task.AgentGitToken(), task.WorktreePath, stageMarker, task.Environment)
	cmd.Env = append(cmd.Env, task.GitIdentityEnv()...)
	cmd.Env = append(cmd.Env, "TMPDIR="+stageTempDir)
	// The prompt must never be an argument: the agent's own `pkill -f <word>` would match it and kill goose.
	cmd.Stdin = strings.NewReader(prompt)

	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return stats, fmt.Errorf("stdout pipe: %w", err)
	}
	stderrPipe, err := cmd.StderrPipe()
	if err != nil {
		return stats, fmt.Errorf("stderr pipe: %w", err)
	}

	log.Info().
		Int64("idRun", task.IdRun).
		Str("stage", task.Stage).
		Str("provider", provider).
		Str("model", task.Model.Name).
		Str("mcpURL", mcpURL).
		Int("maxTurns", task.MaxTurns).
		Str("effort", task.Effort).
		Msg("starting goose")

	start := time.Now()
	if err := cmd.Start(); err != nil {
		return stats, fmt.Errorf("starting goose: %w", err)
	}

	// stream-json emits one NDJSON event per token/tool; scan line-by-line and
	// feed the aggregator, which coalesces the firehose into grouped log lines
	// and accumulates the terminal stats (tokens, tool count, provider error).
	thinking := common.NewThinkingBatcher(a.thinkingSender, task.IdTask, a.cfg.ThinkingLimits)
	thinking.Start(runCtx)
	agg := newStreamAggregator(task.IdRun, func(ev entity.StreamEvent) {
		logStreamEvent(ev, task.IdRun)
		queueThinkingEvent(ev, thinking)
	})
	agg.onCompleteStage = task.ReportStageSubmitted
	done := make(chan struct{})
	go func() {
		scanGooseStream(stdoutPipe, a.cfg.MaxOutputLineBytes, task.IdRun, agg)
		close(done)
	}()
	stderrDone := make(chan struct{})
	go func() {
		common.DrainStderr(stderrPipe, a.cfg.MaxOutputLineBytes, task.IdRun, "goose")
		close(stderrDone)
	}()

	// Both pipes must reach EOF before Wait: Wait closes them as soon as it sees
	// the child exit, which drops whatever the scanners had not read yet — the
	// trailing completion event and the complete_stage tool call land there.
	<-done
	<-stderrDone
	waitErr := cmd.Wait()

	// finish() emits the trailing buffered event, so the batcher must still be
	// running when it is called — stopping first drops the agent's last thought.
	result := agg.finish()
	thinking.Stop()
	if dropped := thinking.DroppedCount(); dropped > 0 {
		log.Warn().Int64("idTask", task.IdTask).Int("dropped", dropped).Msg("thinking events dropped on overflow")
	}
	status, tokensUsed, toolCalls, providerError := result.Status, result.Tokens, result.ToolCalls, result.ProviderError
	turnLimitHit := result.TurnLimitHit
	stats.TokensUsed = tokensUsed
	stats.ToolCallsCount = toolCalls
	stats.DurationMs = int(time.Since(start) / time.Millisecond)
	stats.InputTokens = result.InputTokens
	stats.OutputTokens = result.OutputTokens
	stats.CacheReadTokens = result.CacheReadTokens
	stats.CacheWriteTokens = result.CacheWriteTokens
	stats.CostUsd = result.CostUsd
	stats.CostEstimated = false

	if runCtx.Err() != nil {
		return stats, fmt.Errorf("goose cancelled")
	}
	if !result.CompleteSeen {
		log.Warn().Int64("idRun", task.IdRun).Msg("goose ended without a complete event, token stats missing")
	}

	// Goose reports exhausted credit (HTTP 402) as a notification with exit 0,
	// so the exit code alone can't be trusted. A detected provider error takes
	// precedence and carries a stable code the UI translates.
	if providerError != nil {
		log.Warn().Int64("idRun", task.IdRun).Str("code", providerError.Code).Str("detail", providerError.Detail).Msg("goose provider error")
		return stats, providerError
	}

	// Goose v1.60+ exits 1 on --max-turns, so the turn limit is decided before
	// the exit code. A stage submitted before the cap still succeeds.
	if turnLimitHit && !result.CompleteStageCalled {
		log.Warn().Int64("idRun", task.IdRun).Str("stage", task.Stage).
			Msg("goose reached --max-turns before calling complete_stage")
		return stats, &common.AgentError{
			Code:   common.ErrCodeTurnLimitExhausted,
			Detail: "agent reached --max-turns before calling complete_stage",
		}
	}
	if turnLimitHit {
		return stats, nil
	}

	exitCode := 0
	if waitErr != nil {
		var exitErr *exec.ExitError
		if errors.As(waitErr, &exitErr) {
			exitCode = exitErr.ExitCode()
		} else {
			return stats, fmt.Errorf("goose wait failed: %w", waitErr)
		}
	}
	if exitCode != 0 && result.RunErrorMessage != "" {
		return stats, fmt.Errorf("goose exited with code %d: %s", exitCode, firstLine(result.RunErrorMessage))
	}

	// Success rides entirely on the agent calling the `complete_stage` MCP
	// tool — the gateway never posts output itself. A weaker model sometimes
	// exits 0 after a plain final message without ever submitting, which would
	// hang the run. Turn that into an explicit failure so the tracker fails
	// the run and the user gets Continue/Restart.
	if termErr := mapTerminalStatus(exitCode, status); termErr != nil {
		return stats, termErr
	}
	if !result.CompleteStageCalled {
		log.Warn().Int64("idRun", task.IdRun).Str("stage", task.Stage).
			Msg("goose exited 0 without calling complete_stage — failing stage")
		return stats, &common.AgentError{
			Code:   common.ErrCodeStageNotSubmitted,
			Detail: "agent ended without calling complete_stage",
		}
	}
	return stats, nil
}

// mapTerminalStatus converts (exit code, final status) into an error. A
// non-zero exit is authoritative; finalStatus (from the stream-json
// completion event) only refines the message.
func mapTerminalStatus(exitCode int, finalStatus string) error {
	if exitCode == 0 && isSuccessStatus(finalStatus) {
		return nil
	}
	if finalStatus != "" && !isSuccessStatus(finalStatus) {
		return fmt.Errorf("goose ended with status %q (exit %d)", finalStatus, exitCode)
	}
	if exitCode != 0 {
		return fmt.Errorf("goose exited with code %d", exitCode)
	}
	return nil
}

func isSuccessStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "", "success", "completed", "complete", "done", "ok":
		return true
	default:
		return false
	}
}

// classifyProviderErrorKind maps the kind of a goose `error` content block to
// a stable code. Rate limits and Anthropic's low-credit 400 arrive as "other",
// so that kind still falls back to the message text.
func classifyProviderErrorKind(kind, message string) *common.AgentError {
	switch kind {
	case "authentication":
		return &common.AgentError{Code: common.ErrCodeProviderAuthFailed, Detail: firstLine(message)}
	case "creditsExhausted":
		return &common.AgentError{Code: common.ErrCodeProviderCreditExhausted, Detail: firstLine(message)}
	default:
		return classifyProviderError(message)
	}
}

// classifyProviderError maps error text to a stable code: credit/quota
// exhaustion, rate limiting, or a generic provider error.
func classifyProviderError(text string) *common.AgentError {
	lower := strings.ToLower(text)
	detail := firstLine(text)
	switch {
	case strings.Contains(lower, "credit balance is too low"),
		strings.Contains(lower, "insufficient"),
		strings.Contains(lower, "quota"),
		strings.Contains(lower, "402"):
		return &common.AgentError{Code: common.ErrCodeProviderCreditExhausted, Detail: detail}
	case strings.Contains(lower, "rate limit"),
		strings.Contains(lower, "usage limit"),
		strings.Contains(lower, "too many requests"),
		strings.Contains(lower, "429"):
		return &common.AgentError{Code: common.ErrCodeProviderRateLimited, Detail: detail}
	default:
		return &common.AgentError{Code: common.ErrCodeProviderError, Detail: detail}
	}
}

// firstLine returns the first non-empty trimmed line of s — a concise UI
// detail instead of the full multi-paragraph provider error.
func firstLine(s string) string {
	for _, line := range strings.Split(s, "\n") {
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			return trimmed
		}
	}
	return strings.TrimSpace(s)
}

// tokensFromMap sums a token total, tolerating a couple of key layouts
// (total_tokens/total, or input+output). Returns 0 if none.
func tokensFromMap(m map[string]any) int {
	if t, ok := common.NumberField(m, "total_tokens"); ok && t > 0 {
		return t
	}
	if t, ok := common.NumberField(m, "total"); ok && t > 0 {
		return t
	}
	in, _ := common.NumberField(m, "input_tokens")
	out, _ := common.NumberField(m, "output_tokens")
	if in == 0 {
		in, _ = common.NumberField(m, "input")
	}
	if out == 0 {
		out, _ = common.NumberField(m, "output")
	}
	if in+out > 0 {
		return in + out
	}
	return 0
}

func (a *GooseAdapter) Cancel(_ context.Context, runID common.RunID) error {
	a.sessions.Terminate(runID)
	return nil
}

// childEnv builds the goose subprocess env: common.AgentEnv (inherited env
// without the gateway secrets, plus the run's git token unless it is empty
// and the run's worktree path)
// plus goose wiring.
// Unlike the claude adapter it does NOT scrub ANTHROPIC_API_KEY — for goose
// the API key IS the BYOK billing path. GIT_PAGER=cat avoids the implement
// stage's `git log`/`git diff` blocking on a pager; GOOSE_DISABLE_KEYRING=1
// skips the OS keyring in headless mode.
//
// The tracker MCP URL + bearer are NOT set here — writeGooseConfig writes
// them literally into config.yaml per run (goose doesn't substitute ${ENV} in
// the extension uri).
func childEnv(cfg *common.GooseConfig, provider, effort, gitToken, worktreePath, stageMarker string, environment *common.AgentEnvironment) []string {
	out := common.AgentEnv(os.Environ(), gitToken, worktreePath, environment)
	out = append(out,
		"GIT_PAGER=cat",
		"GOOSE_DISABLE_KEYRING=1",
		"GOOSE_PROVIDER="+provider,
		"GOOSE_DISABLE_SESSION_NAMING=true",
		fmt.Sprintf("GOOSE_DEFAULT_EXTENSION_TIMEOUT=%d", cfg.DefaultExtensionTimeoutSeconds),
		fmt.Sprintf("GOOSE_STOP_HOOK_BLOCK_CAP=%d", cfg.StopHookBlockCap),
		stageMarkerEnv+"="+stageMarker,
	)
	if cfg.AnthropicAPIKey != "" {
		out = append(out, "ANTHROPIC_API_KEY="+cfg.AnthropicAPIKey)
	}
	if cfg.GoogleAPIKey != "" {
		out = append(out, "GOOGLE_API_KEY="+cfg.GoogleAPIKey)
	}
	if cfg.OllamaHost != "" {
		out = append(out, "OLLAMA_HOST="+cfg.OllamaHost)
	}
	if effort != "" {
		out = append(out, "GOOSE_THINKING_EFFORT="+effort)
	}
	return out
}

// gooseBinary returns the path to the goose CLI. The GOOSE_BINARY env var
// override lets the unit tests point at a stub script without the real binary.
func gooseBinary() string {
	if p := os.Getenv("GOOSE_BINARY"); p != "" {
		return p
	}
	return defaultGooseBinary
}
