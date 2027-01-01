package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type AgentTaskRepository struct {
	pool *pgxpool.Pool
	agentRunChangeReporter
}

func NewAgentTaskRepository(pool *pgxpool.Pool, agentRunChanges AgentRunChangeListener) *AgentTaskRepository {
	return &AgentTaskRepository{pool: pool, agentRunChangeReporter: agentRunChangeReporter{listener: agentRunChanges}}
}

const agentTaskColumns = `
	id_task, id_run, id_user_agent, stage, attempt_no, status, id_result_message,
	error_reason, error_detail,
	tokens_used, duration_ms, tool_calls_count,
	input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
	cost_usd, cost_estimated,
	started_at, finished_at, last_heartbeat_at, created_at,
	thinking_tail, thinking_blob IS NOT NULL,
	model, max_turns, effort, chat_mode, id_message_seen`

func scanAgentTask(row pgx.Row) (*model.AgentTask, error) {
	task := &model.AgentTask{}
	err := row.Scan(
		&task.IdTask, &task.IdRun, &task.IdUserAgent, &task.Stage, &task.AttemptNo, &task.Status, &task.IdResultMessage,
		&task.ErrorReason, &task.ErrorDetail,
		&task.TokensUsed, &task.DurationMs, &task.ToolCallsCount,
		&task.InputTokens, &task.OutputTokens, &task.CacheReadTokens, &task.CacheWriteTokens,
		&task.CostUsd, &task.CostEstimated,
		&task.StartedAt, &task.FinishedAt, &task.LastHeartbeatAt, &task.CreatedAt,
		&task.ThinkingTail, &task.HasThinking,
		&task.Model, &task.MaxTurns, &task.Effort, &task.ChatMode, &task.IdMessageSeen,
	)
	if err != nil {
		return nil, fmt.Errorf("scanning agent task: %w", err)
	}
	return task, nil
}

// Insert creates a pending task for a stage attempt. idUserAgent is the
// executing agent, which can differ across stages after a manual hand-off.
func (r *AgentTaskRepository) Insert(ctx context.Context, idRun, idUserAgent int64, stage string, attemptNo int) (*model.AgentTask, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO agent.task (id_run, id_user_agent, stage, attempt_no, status)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING %s`, agentTaskColumns),
		idRun, idUserAgent, stage, attemptNo, constants.TaskStatusPending,
	)
	return r.reportTask(ctx, row)
}

// reportTask reads the task a write returned and reports the change of its run.
func (r *AgentTaskRepository) reportTask(ctx context.Context, row pgx.Row) (*model.AgentTask, error) {
	task, err := scanAgentTask(row)
	if err != nil {
		return nil, err
	}
	r.agentRunsChanged(ctx, AgentRunChange{IdsRun: []int64{task.IdRun}})
	return task, nil
}

func (r *AgentTaskRepository) SetRunConfig(ctx context.Context, idTask int64, model *string, maxTurns int, effort *string) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx, `UPDATE agent.task SET model = $2, max_turns = $3, effort = $4 WHERE id_task = $1`,
		idTask, model, maxTurns, effort)
	if err != nil {
		return fmt.Errorf("setting task run config: %w", err)
	}
	return nil
}

// SetChatConfig records the model and the effort a chat turn runs with; a chat turn has no max turns of its own.
func (r *AgentTaskRepository) SetChatConfig(ctx context.Context, idTask int64, model, effort *string) error {
	db := extctx.GetDb(ctx, r.pool)
	if _, err := db.Exec(ctx, `UPDATE agent.task SET model = $2, effort = $3 WHERE id_task = $1`, idTask, model, effort); err != nil {
		return fmt.Errorf("setting chat task config: %w", err)
	}
	return nil
}

// SetIdMessageSeen records the newest issue message of the conversation the task was dispatched with.
func (r *AgentTaskRepository) SetIdMessageSeen(ctx context.Context, idTask, idMessageSeen int64) error {
	db := extctx.GetDb(ctx, r.pool)
	if _, err := db.Exec(ctx, `UPDATE agent.task SET id_message_seen = $2 WHERE id_task = $1`, idTask, idMessageSeen); err != nil {
		return fmt.Errorf("setting id_message_seen of task %d: %w", idTask, err)
	}
	return nil
}

func (r *AgentTaskRepository) LoadById(ctx context.Context, idTask int64) (*model.AgentTask, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`SELECT %s FROM agent.task WHERE id_task = $1`, agentTaskColumns), idTask)
	task, err := scanAgentTask(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrTaskNotFound
	}
	return task, err
}

// LoadAgentForTask returns the id of the agent that owns the task's run, in one
// query and without loading either row in full.
func (r *AgentTaskRepository) LoadAgentForTask(ctx context.Context, idTask int64) (int64, error) {
	db := extctx.GetDb(ctx, r.pool)
	var idUserAgent int64
	err := db.QueryRow(ctx, `
		SELECT r.id_user_agent
		FROM agent.task t
		JOIN agent.run r ON r.id_run = t.id_run
		WHERE t.id_task = $1`,
		idTask,
	).Scan(&idUserAgent)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrTaskNotFound
	}
	if err != nil {
		return 0, fmt.Errorf("loading the agent of task %d: %w", idTask, err)
	}
	return idUserAgent, nil
}

func (r *AgentTaskRepository) LoadByRun(ctx context.Context, idRun int64) ([]*model.AgentTask, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, fmt.Sprintf(`SELECT %s FROM agent.task WHERE id_run = $1 ORDER BY created_at ASC`, agentTaskColumns), idRun)
	if err != nil {
		return nil, fmt.Errorf("querying tasks by run: %w", err)
	}
	defer rows.Close()

	var tasks []*model.AgentTask
	for rows.Next() {
		task, scanErr := scanAgentTask(rows)
		if scanErr != nil {
			return nil, scanErr
		}
		tasks = append(tasks, task)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating tasks by run: %w", err)
	}
	return tasks, nil
}

func (r *AgentTaskRepository) LoadLatestForStage(ctx context.Context, idRun int64, stage string) (*model.AgentTask, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`
		SELECT %s FROM agent.task
		WHERE id_run = $1 AND stage = $2
		ORDER BY attempt_no DESC
		LIMIT 1`, agentTaskColumns),
		idRun, stage,
	)
	task, err := scanAgentTask(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return task, err
}

// TransitionStatus is a CAS-style update: sets started_at on transition to
// active, finished_at on transition to a terminal status.
func (r *AgentTaskRepository) TransitionStatus(ctx context.Context, idTask int64, fromStatus, toStatus string) (*model.AgentTask, error) {
	db := extctx.GetDb(ctx, r.pool)

	timingClause := ""
	switch toStatus {
	case constants.TaskStatusActive:
		timingClause = ", started_at = COALESCE(started_at, now()), last_heartbeat_at = now()"
	case constants.TaskStatusCompleted, constants.TaskStatusFailed, constants.TaskStatusCancelled:
		timingClause = ", finished_at = COALESCE(finished_at, now())"
	}

	row := db.QueryRow(ctx, fmt.Sprintf(`
		UPDATE agent.task
		SET status = $3 %s
		WHERE id_task = $1 AND status = $2
		RETURNING %s`, timingClause, agentTaskColumns),
		idTask, fromStatus, toStatus,
	)
	task, err := r.reportTask(ctx, row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrTaskStatusMismatch
	}
	return task, err
}

// CompleteReconcilable transitions a task to toStatus from `active` (normal
// completion) or from `failed` with a recoverable error_reason (a late
// complete_stage from a gateway orphaned by a restart). Otherwise returns
// ErrTaskStatusMismatch so the caller can no-op instead of corrupting state.
func (r *AgentTaskRepository) CompleteReconcilable(ctx context.Context, idTask int64, toStatus string, recoverableReasons []string) (*model.AgentTask, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`
		UPDATE agent.task
		SET status = $2, finished_at = COALESCE(finished_at, now())
		WHERE id_task = $1
		  AND (status = 'active'
		       OR (status = 'failed' AND error_reason = ANY($3)))
		RETURNING %s`, agentTaskColumns),
		idTask, toStatus, recoverableReasons,
	)
	task, err := r.reportTask(ctx, row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrTaskStatusMismatch
	}
	return task, err
}

func (r *AgentTaskRepository) SetResultAndStats(
	ctx context.Context,
	idTask int64,
	idResultMessage *int64,
	tokensUsed, durationMs, toolCallsCount *int,
) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx, `
		UPDATE agent.task
		SET id_result_message = $2,
		    tokens_used = $3,
		    duration_ms = $4,
		    tool_calls_count = $5
		WHERE id_task = $1`,
		idTask, idResultMessage, tokensUsed, durationMs, toolCallsCount,
	)
	if err != nil {
		return fmt.Errorf("setting task output and stats: %w", err)
	}
	return nil
}

// UpdateStats backfills usage counters for the gateway success path, since
// complete_stage rarely carries them and the stats panel would otherwise
// stay at zero. A nil field keeps the existing value.
func (r *AgentTaskRepository) UpdateStats(
	ctx context.Context,
	idTask int64,
	tokensUsed, durationMs, toolCallsCount *int,
	inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens *int,
	costUsd *float64, costEstimated bool,
) error {
	db := extctx.GetDb(ctx, r.pool)
	var idRun int64
	err := db.QueryRow(ctx, `
		UPDATE agent.task
		SET tokens_used        = COALESCE($2, tokens_used),
		    duration_ms        = COALESCE($3, duration_ms),
		    tool_calls_count   = COALESCE($4, tool_calls_count),
		    input_tokens       = COALESCE($5, input_tokens),
		    output_tokens      = COALESCE($6, output_tokens),
		    cache_read_tokens  = COALESCE($7, cache_read_tokens),
		    cache_write_tokens = COALESCE($8, cache_write_tokens),
		    cost_usd           = COALESCE($9, cost_usd),
		    cost_estimated     = $10
		WHERE id_task = $1
		RETURNING id_run`,
		idTask, tokensUsed, durationMs, toolCallsCount,
		inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens,
		costUsd, costEstimated,
	).Scan(&idRun)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("updating task stats: %w", err)
	}
	r.agentRunsChanged(ctx, AgentRunChange{IdsRun: []int64{idRun}})
	return nil
}

// SetChatMode fixes the mode of a chat turn's attempt; a mode already set is kept.
func (r *AgentTaskRepository) SetChatMode(ctx context.Context, idTask int64, mode string) (*model.AgentTask, error) {
	row := extctx.GetDb(ctx, r.pool).QueryRow(ctx, fmt.Sprintf(`
		UPDATE agent.task SET chat_mode = coalesce(chat_mode, $2)
		WHERE id_task = $1
		RETURNING %s`, agentTaskColumns),
		idTask, mode,
	)
	return scanAgentTask(row)
}

func (r *AgentTaskRepository) SetError(ctx context.Context, idTask int64, reason, detail string) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx, `
		UPDATE agent.task
		SET error_reason = $2, error_detail = $3
		WHERE id_task = $1`,
		idTask, reason, detail,
	)
	if err != nil {
		return fmt.Errorf("setting task error: %w", err)
	}
	return nil
}

// RecordHeartbeat reports a change of the run only when the task was silent for constants.StaleHeartbeatAge.
func (r *AgentTaskRepository) RecordHeartbeat(ctx context.Context, idTask int64) error {
	db := extctx.GetDb(ctx, r.pool)
	var idRun int64
	var wasStale bool
	err := db.QueryRow(ctx, `
		WITH previous AS (
			SELECT id_task, coalesce(last_heartbeat_at, started_at) AS heard_at
			FROM agent.task
			WHERE id_task = $1 AND status = 'active'
			FOR UPDATE
		)
		UPDATE agent.task t
		SET last_heartbeat_at = now()
		FROM previous
		WHERE t.id_task = previous.id_task
		RETURNING t.id_run, coalesce(previous.heard_at < now() - $2::interval, false)`,
		idTask, constants.StaleHeartbeatAge,
	).Scan(&idRun, &wasStale)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrTaskStatusMismatch
	}
	if err != nil {
		return fmt.Errorf("recording task heartbeat: %w", err)
	}
	if wasStale {
		r.agentRunsChanged(ctx, AgentRunChange{IdsRun: []int64{idRun}})
	}
	return nil
}

// FailStaleHeartbeats marks active tasks with no heartbeat for longer than
// maxAge as failed and returns them, so the caller can interrupt their runs. It reports also the
// runs that are silent for constants.StaleHeartbeatAge, as no write tells about those.
func (r *AgentTaskRepository) FailStaleHeartbeats(ctx context.Context, maxAge time.Duration) ([]FailedTask, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		WITH failed AS (
			UPDATE agent.task
			SET status = 'failed',
			    finished_at = now(),
			    error_reason = COALESCE(error_reason, 'heartbeat_stale')
			WHERE status = 'active'
			  AND last_heartbeat_at < now() - $1::interval
			RETURNING id_run, id_task
		)
		SELECT id_run, id_task, true FROM failed
		UNION ALL
		SELECT id_run, id_task, false
		FROM agent.task
		WHERE status = 'active'
		  AND coalesce(last_heartbeat_at, started_at) < now() - $2::interval
		  AND id_task NOT IN (SELECT id_task FROM failed)`,
		maxAge, constants.StaleHeartbeatAge,
	)
	if err != nil {
		return nil, fmt.Errorf("failing stale heartbeats: %w", err)
	}
	var failed []FailedTask
	var idsRun []int64
	var task FailedTask
	var isFailed bool
	_, err = pgx.ForEachRow(rows, []any{&task.IdRun, &task.IdTask, &isFailed}, func() error {
		idsRun = append(idsRun, task.IdRun)
		if isFailed {
			failed = append(failed, task)
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("reading stale heartbeats: %w", err)
	}
	r.agentRunsChanged(ctx, AgentRunChange{IdsRun: idsRun})
	return failed, nil
}

// FailActiveForAgent marks every active task of the agent's runs as failed and
// returns them. Used when a gateway reports a (re)start: its
// in-flight subprocesses are gone, so the caller fails those runs so the user
// sees Continue/Restart.
func (r *AgentTaskRepository) FailActiveForAgent(ctx context.Context, idUserAgent int64) ([]FailedTask, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		UPDATE agent.task t
		SET status = 'failed',
		    finished_at = now(),
		    error_reason = COALESCE(error_reason, 'gateway_restart')
		FROM agent.run r
		WHERE t.id_run = r.id_run
		  AND r.id_user_agent = $1
		  AND t.status = 'active'
		RETURNING t.id_run, t.id_task`,
		idUserAgent,
	)
	if err != nil {
		return nil, fmt.Errorf("failing active tasks for agent: %w", err)
	}
	failed, err := pgx.CollectRows(rows, pgx.RowToStructByPos[FailedTask])
	if err != nil {
		return nil, fmt.Errorf("reading failed tasks for agent: %w", err)
	}
	idsRun := make([]int64, len(failed))
	for i, task := range failed {
		idsRun[i] = task.IdRun
	}
	r.agentRunsChanged(ctx, AgentRunChange{IdsRun: idsRun})
	return failed, nil
}

// FailedTask is a task a bulk update failed, with the run it belongs to.
type FailedTask struct {
	IdRun  int64
	IdTask int64
}

// AgentHasActiveTask reports whether the agent has any task currently active,
// so the scheduler can skip dispatching while it's busy with a stage.
func (r *AgentTaskRepository) BotHasActiveTask(ctx context.Context, idUserAgent int64) (bool, error) {
	db := extctx.GetDb(ctx, r.pool)
	var n int
	err := db.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM agent.task t
		JOIN agent.run r ON r.id_run = t.id_run
		WHERE r.id_user_agent = $1 AND t.status = 'active'`,
		idUserAgent,
	).Scan(&n)
	if err != nil {
		return false, fmt.Errorf("checking agent active task: %w", err)
	}
	return n > 0, nil
}

// CancelNonTerminalForRun cancels every pending or active task under the run
// and returns the ids of the tasks it cancelled.
func (r *AgentTaskRepository) CancelNonTerminalForRun(ctx context.Context, idRun int64) ([]int64, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		UPDATE agent.task
		SET status = 'cancelled', finished_at = now()
		WHERE id_run = $1 AND status IN ('pending', 'active')
		RETURNING id_task`,
		idRun,
	)
	if err != nil {
		return nil, fmt.Errorf("cancelling non-terminal tasks for run: %w", err)
	}
	defer rows.Close()

	var idsTask []int64
	for rows.Next() {
		var idTask int64
		if err := rows.Scan(&idTask); err != nil {
			return nil, fmt.Errorf("scanning cancelled task: %w", err)
		}
		idsTask = append(idsTask, idTask)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating cancelled tasks: %w", err)
	}
	if len(idsTask) > 0 {
		r.agentRunsChanged(ctx, AgentRunChange{IdsRun: []int64{idRun}})
	}
	return idsTask, nil
}

// StatsForRun returns aggregate counters per stage / per status.
func (r *AgentTaskRepository) StatsForRun(ctx context.Context, idRun int64) (*model.RunStatsRes, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		SELECT stage, status, COUNT(*),
		       COALESCE(SUM(tokens_used), 0),
		       COALESCE(SUM(duration_ms), 0),
		       COALESCE(SUM(tool_calls_count), 0),
		       COALESCE(SUM(input_tokens), 0),
		       COALESCE(SUM(output_tokens), 0),
		       COALESCE(SUM(cache_read_tokens), 0),
		       COALESCE(SUM(cache_write_tokens), 0),
		       SUM(cost_usd),
		       BOOL_OR(cost_estimated)
		FROM agent.task
		WHERE id_run = $1
		GROUP BY stage, status`,
		idRun,
	)
	if err != nil {
		return nil, fmt.Errorf("querying run stats: %w", err)
	}
	defer rows.Close()

	stats := &model.RunStatsRes{AttemptsPerStage: map[string]int{}}
	for rows.Next() {
		var stage, status string
		var count, tokens, duration, toolCalls int
		var inputTokens, outputTokens, cacheRead, cacheWrite int
		var costUsd *float64
		var costEstimated bool
		if scanErr := rows.Scan(&stage, &status, &count, &tokens, &duration, &toolCalls,
			&inputTokens, &outputTokens, &cacheRead, &cacheWrite, &costUsd, &costEstimated); scanErr != nil {
			return nil, fmt.Errorf("scanning run stats: %w", scanErr)
		}
		stats.TotalTokensUsed += tokens
		stats.TotalDurationMs += duration
		stats.TotalToolCallsCount += toolCalls
		stats.TotalInputTokens += inputTokens
		stats.TotalOutputTokens += outputTokens
		stats.TotalCacheReadTokens += cacheRead
		stats.TotalCacheWriteTokens += cacheWrite
		if costUsd != nil {
			if stats.TotalCostUsd == nil {
				stats.TotalCostUsd = new(float64)
			}
			*stats.TotalCostUsd += *costUsd
		}
		if costEstimated {
			stats.CostEstimated = true
		}
		stats.AttemptsPerStage[stage] += count
		if status == constants.TaskStatusFailed {
			stats.FailedAttempts += count
		}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating run stats: %w", err)
	}

	stats.TokensByModel, err = r.tokensByModel(ctx, idRun)
	if err != nil {
		return nil, err
	}
	return stats, nil
}

func (r *AgentTaskRepository) tokensByModel(ctx context.Context, idRun int64) (map[string]int, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT model, SUM(tokens_used)
		FROM agent.task
		WHERE id_run = $1 AND model IS NOT NULL AND tokens_used IS NOT NULL
		GROUP BY model`,
		idRun,
	)
	if err != nil {
		return nil, fmt.Errorf("querying tokens by model: %w", err)
	}
	defer rows.Close()

	byModel := map[string]int{}
	for rows.Next() {
		var model string
		var tokens int
		if err := rows.Scan(&model, &tokens); err != nil {
			return nil, fmt.Errorf("scanning tokens by model: %w", err)
		}
		byModel[model] = tokens
	}
	return byModel, rows.Err()
}

// LoadAgentActiveTask returns the stage the agent runs right now, or nil. The
// scheduler keeps one active task per agent.
func (r *AgentTaskRepository) LoadAgentActiveTask(ctx context.Context, idUserAgent int64) (*model.AgentActiveTask, error) {
	active := &model.AgentActiveTask{}
	err := extctx.GetDb(ctx, r.pool).QueryRow(ctx, `
		SELECT tsk.id_task, tsk.id_run, run.kind, coalesce(run.id_project, 0), iss.id_issue_public, tsk.stage
		FROM agent.task tsk
		JOIN agent.run run ON run.id_run = tsk.id_run
		LEFT JOIN issues.issue iss ON iss.id_issue = run.id_issue
		WHERE run.id_user_agent = $1 AND tsk.status = $2
		ORDER BY tsk.started_at DESC NULLS LAST, tsk.id_task DESC
		LIMIT 1`,
		idUserAgent, constants.TaskStatusActive,
	).Scan(&active.IdTask, &active.IdRun, &active.Kind, &active.IdProject, &active.IdIssuePublic, &active.Stage)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("loading active task of agent %d: %w", idUserAgent, err)
	}
	return active, nil
}
