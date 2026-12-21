package common

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/rs/zerolog/log"
)

// TrackerClient sends HMAC-signed requests to the tracker REST API on behalf
// of the gateway. Surface is intentionally small — per-task heartbeats and
// per-stage completion; the API drives queueing, scheduling, and crash
// recovery, and run-level transitions are not the gateway's concern.
type TrackerClient struct {
	cfg     *Config
	client  *http.Client
	secrets *SecretSet
	// envSecrets are masked in thinking events only.
	envSecrets *SecretSet
}

func NewTrackerClient(cfg *Config) *TrackerClient {
	return &TrackerClient{
		cfg:        cfg,
		client:     &http.Client{Timeout: 15 * time.Second},
		secrets:    NewSecretSet(),
		envSecrets: NewSecretSet(),
	}
}

// CompleteStagePayload mirrors api/internal/model.CompleteStageReq.
type CompleteStagePayload struct {
	Outcome        string `json:"outcome"`
	Message        string `json:"message,omitempty"`
	MessageKind    string `json:"messageKind,omitempty"`
	PrUrl          string `json:"prUrl,omitempty"`
	BranchName     string `json:"branchName,omitempty"`
	TokensUsed     *int   `json:"tokensUsed,omitempty"`
	DurationMs     *int   `json:"durationMs,omitempty"`
	ToolCallsCount *int   `json:"toolCallsCount,omitempty"`
	ErrorReason    string `json:"errorReason,omitempty"`
	ErrorDetail    string `json:"errorDetail,omitempty"`
}

// CompleteStage posts the outcome of a stage attempt. Called by the
// orchestrator only on the error path; the success path goes through the
// agent's own `complete_stage` MCP tool call, which hits the same endpoint.
func (tc *TrackerClient) CompleteStage(ctx context.Context, idTask int64, payload CompleteStagePayload) error {
	return tc.post(ctx, fmt.Sprintf("/agent/task/%d/complete", idTask), payload)
}

func (tc *TrackerClient) RedactSecret(secret string) {
	tc.secrets.Add(secret)
}

func (tc *TrackerClient) ForgetSecret(secret string) {
	tc.secrets.Remove(secret)
}

// RedactEnvSecrets registers the secret-looking values of environ for masking
// in thinking events.
func (tc *TrackerClient) RedactEnvSecrets(environ []string) {
	for _, secret := range EnvSecrets(environ) {
		tc.envSecrets.Add(secret)
	}
}

// RedactSecrets masks every registered secret in a thinking event's text.
func (tc *TrackerClient) RedactSecrets(text string) string {
	secrets := append(tc.secrets.longestFirst(), tc.envSecrets.longestFirst()...)
	sortLongestFirst(secrets)
	return redactText(text, secrets)
}

// SendTaskHeartbeat refreshes last_heartbeat_at on the agent_task row.
func (tc *TrackerClient) SendTaskHeartbeat(ctx context.Context, idTask int64) error {
	return tc.post(ctx, fmt.Sprintf("/agent/task/%d/heartbeat", idTask), nil)
}

// ReportRecovered tells the tracker this gateway just (re)started, so any
// tasks it was running are orphaned; the API fails them and their runs (the
// user sees Continue/Restart). It also carries the models this gateway allows,
// which are the only ones the tracker offers. Called once on startup; best-effort.
func (tc *TrackerClient) ReportRecovered(ctx context.Context) error {
	type body struct {
		Models        []string `json:"models"`
		ModelDefault  string   `json:"modelDefault"`
		MaxTurnsLimit int      `json:"maxTurnsLimit"`
	}
	return tc.post(ctx, "/agent/gateway/recovered", body{
		Models:        tc.cfg.Models.Ids(),
		ModelDefault:  tc.cfg.Models.Default.Id(),
		MaxTurnsLimit: tc.cfg.MaxTurnsLimit,
	})
}

func (tc *TrackerClient) ReportModelThinking(ctx context.Context, isThinkingByModel map[string]bool) error {
	type body struct {
		IsThinkingByModel map[string]bool `json:"isThinkingByModel"`
	}
	return tc.post(ctx, "/agent/gateway/thinking", body{IsThinkingByModel: isThinkingByModel})
}

// UpdateTaskStats overwrites tokens / duration / tool-call counters on the
// agent_task row with what the adapter measured — the agent rarely passes
// these via complete_stage, so without this call they stay zero. headCommit is
// the commit of a chat turn's worktree, omitted when empty.
func (tc *TrackerClient) UpdateTaskStats(ctx context.Context, idTask int64, stats RunStats, headCommit string) error {
	type body struct {
		TokensUsed       int      `json:"tokensUsed"`
		DurationMs       int      `json:"durationMs"`
		ToolCallsCount   int      `json:"toolCallsCount"`
		InputTokens      int      `json:"inputTokens"`
		OutputTokens     int      `json:"outputTokens"`
		CacheReadTokens  int      `json:"cacheReadTokens"`
		CacheWriteTokens int      `json:"cacheWriteTokens"`
		CostUsd          *float64 `json:"costUsd"`
		CostEstimated    bool     `json:"costEstimated"`
		HeadCommit       string   `json:"headCommit,omitempty"`
	}
	statsBody := body{
		TokensUsed:       stats.TokensUsed,
		DurationMs:       stats.DurationMs,
		ToolCallsCount:   stats.ToolCallsCount,
		InputTokens:      stats.InputTokens,
		OutputTokens:     stats.OutputTokens,
		CacheReadTokens:  stats.CacheReadTokens,
		CacheWriteTokens: stats.CacheWriteTokens,
		CostUsd:          stats.CostUsd,
		CostEstimated:    stats.CostEstimated,
		HeadCommit:       headCommit,
	}
	return tc.post(ctx, fmt.Sprintf("/agent/task/%d/stats", idTask), statsBody)
}

// SendThinking posts one batch of the task's thinking events to the tracker.
func (tc *TrackerClient) SendThinking(ctx context.Context, idTask int64, seq int, events []ThinkingEvent) error {
	type body struct {
		Seq    int             `json:"seq"`
		Events []ThinkingEvent `json:"events"`
	}
	return tc.post(ctx, fmt.Sprintf("/agent/task/%d/thinking", idTask), body{Seq: seq, Events: events})
}

func (tc *TrackerClient) post(ctx context.Context, path string, body any) error {
	var bodyBytes []byte
	if body != nil {
		var err error
		bodyBytes, err = json.Marshal(body)
		if err != nil {
			return fmt.Errorf("marshaling body: %w", err)
		}
		bodyBytes = tc.secrets.RedactJson(bodyBytes)
	}

	url := tc.cfg.TrackerAPIUrl + path
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(bodyBytes))
	if err != nil {
		return fmt.Errorf("building request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	tc.signRequest(req, bodyBytes)

	resp, err := tc.client.Do(req)
	if err != nil {
		return fmt.Errorf("POST %s: %w", path, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		responseBody, _ := io.ReadAll(resp.Body)
		// The tracker renders a uniform { code, message, translateKey } error body;
		// surface the code so failures are diagnosable without the raw payload.
		var apiErr struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		}
		_ = json.Unmarshal(responseBody, &apiErr)
		log.Warn().
			Str("path", path).
			Int("status", resp.StatusCode).
			Str("code", apiErr.Code).
			Str("body", string(responseBody)).
			Msg("tracker API error")
		return &TrackerAPIError{Path: path, Status: resp.StatusCode, Code: apiErr.Code, Message: apiErr.Message}
	}
	return nil
}

const ErrCodeTaskNotRunningByAgent = "TASK_NOT_RUNNING_BY_AGENT"

type TrackerAPIError struct {
	Path    string
	Status  int
	Code    string
	Message string
}

func (e *TrackerAPIError) Error() string {
	if e.Code != "" {
		return fmt.Sprintf("POST %s: status %d (%s: %s)", e.Path, e.Status, e.Code, e.Message)
	}
	return fmt.Sprintf("POST %s: status %d", e.Path, e.Status)
}

func IsTrackerErrorCode(err error, code string) bool {
	var apiErr *TrackerAPIError
	return errors.As(err, &apiErr) && apiErr.Code == code
}

func (tc *TrackerClient) signRequest(req *http.Request, body []byte) {
	ts := time.Now().Unix()
	payload := fmt.Sprintf("%d.%s", ts, body)
	mac := hmac.New(sha256.New, tc.cfg.WebhookSecret)
	mac.Write([]byte(payload))
	sig := fmt.Sprintf("t=%d,v1=%s", ts, hex.EncodeToString(mac.Sum(nil)))

	req.Header.Set("Authorization", "Bearer "+tc.cfg.AgentApiKey)
	req.Header.Set("X-Tracker-Signature", sig)
	req.Header.Set("X-Tracker-Event-Id", fmt.Sprintf("%d", time.Now().UnixNano()))
}
