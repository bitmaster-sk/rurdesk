package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// isUniqueViolation reports whether err is a Postgres unique-constraint violation
// (SQLSTATE 23505).
func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// PhaseTransitioner applies issue-state side effects when a run transitions phase.
type PhaseTransitioner interface {
	Transition(ctx context.Context, idProject, idIssue int64, toPhase string)
}

// AgentRunEventListener learns about the event of every phase change once the change is committed.
type AgentRunEventListener interface {
	AgentRunEventCommitted(ctx context.Context, idEvent int64)
}

type AgentRunRepository struct {
	pool              *pgxpool.Pool
	phaseTransitioner PhaseTransitioner
	eventListener     AgentRunEventListener
	agentRunChangeReporter
}

func NewAgentRunRepository(pool *pgxpool.Pool, agentRunChanges AgentRunChangeListener) *AgentRunRepository {
	return &AgentRunRepository{pool: pool, agentRunChangeReporter: agentRunChangeReporter{listener: agentRunChanges}}
}

func (r *AgentRunRepository) WithPhaseStateTransitioner(transitioner PhaseTransitioner) *AgentRunRepository {
	r.phaseTransitioner = transitioner
	return r
}

func (r *AgentRunRepository) WithAgentRunEventListener(listener AgentRunEventListener) *AgentRunRepository {
	r.eventListener = listener
	return r
}

// transitionState must be called by every method that writes agent.run.phase, or that phase skips the project's event-to-state mapping.
func (r *AgentRunRepository) transitionState(ctx context.Context, run *model.AgentRun, event string) {
	if r.phaseTransitioner == nil || run == nil || run.IdIssue == nil {
		return
	}
	r.phaseTransitioner.Transition(ctx, run.IdProject, *run.IdIssue, event)
}

// phaseWrite keeps a phase write and the issue state it maps to in one transaction, so a
// concurrent reader can never see the new phase while the issue still holds the old state.
// An ambient transaction is joined rather than nested, and ErrPhaseMismatch commits the
// no-op instead of rolling back a transaction that wrote nothing.
func (r *AgentRunRepository) phaseWrite(
	ctx context.Context,
	write func(context.Context) (*model.AgentRun, error),
) (*model.AgentRun, error) {
	if extctx.HasTx(ctx) {
		return write(ctx)
	}

	var run *model.AgentRun
	var writeErr error
	txErr := extctx.RunInTx(ctx, r.pool, func(txCtx context.Context) error {
		run, writeErr = write(txCtx)
		if writeErr != nil && !errors.Is(writeErr, ErrPhaseMismatch) {
			return writeErr
		}
		return nil
	})
	if writeErr != nil {
		return nil, writeErr
	}
	if txErr != nil {
		return nil, txErr
	}
	return run, nil
}

// id_project is NULL for a chat without a project; model.AgentRun.IdProject reads
// it as 0, so every loader built on this list handles chat runs.
const agentRunColumns = `
	id_run, id_issue, id_release, id_user_agent, coalesce(id_project, 0) AS id_project, kind, id_git_integration, base_branch,
	phase, stage_plan, queue_position,
	pr_url, pr_host_type, pr_id, branch_name, error_message,
	approved_mockup_ref,
	started_at, finished_at, created_at`

func scanAgentRun(row pgx.Row) (*model.AgentRun, error) {
	run := &model.AgentRun{}
	err := row.Scan(
		&run.IdRun, &run.IdIssue, &run.IdRelease, &run.IdUserAgent, &run.IdProject, &run.Kind, &run.IdGitIntegration, &run.BaseBranch,
		&run.Phase, &run.StagePlan, &run.QueuePosition,
		&run.PrUrl, &run.PrHostType, &run.PrId, &run.BranchName, &run.ErrorMessage,
		&run.ApprovedMockupRef,
		&run.StartedAt, &run.FinishedAt, &run.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("scanning agent run: %w", err)
	}
	return run, nil
}

func (r *AgentRunRepository) InsertForIssue(ctx context.Context, idIssue, idUserAgent, idProject int64, stagePlan json.RawMessage) (*model.AgentRun, error) {
	return r.Insert(ctx, &model.AgentRun{IdIssue: &idIssue, IdUserAgent: idUserAgent, IdProject: idProject, Kind: constants.RunKindIssue}, stagePlan)
}

func (r *AgentRunRepository) InsertForRelease(ctx context.Context, idRelease, idUserAgent, idProject int64, stagePlan json.RawMessage) (*model.AgentRun, error) {
	return r.Insert(ctx, &model.AgentRun{IdRelease: &idRelease, IdUserAgent: idUserAgent, IdProject: idProject, Kind: constants.RunKindReleaseNotes}, stagePlan)
}

// InsertForConversation creates the chat run of a conversation, queued for its
// first turn. A chat without a main project has no project (NULL).
func (r *AgentRunRepository) InsertForConversation(ctx context.Context, idUserAgent int64, idProject *int64) (*model.AgentRun, error) {
	return r.insertConversationRun(ctx, constants.RunKindChat, idUserAgent, idProject)
}

// InsertForReportConversation creates the run of a conversation about a report, queued for its first turn.
func (r *AgentRunRepository) InsertForReportConversation(ctx context.Context, idUserAgent int64, idProject *int64) (*model.AgentRun, error) {
	return r.insertConversationRun(ctx, constants.RunKindReport, idUserAgent, idProject)
}

func (r *AgentRunRepository) insertConversationRun(ctx context.Context, kind string, idUserAgent int64, idProject *int64) (*model.AgentRun, error) {
	row := extctx.GetDb(ctx, r.pool).QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO agent.run (id_user_agent, id_project, kind, phase, stage_plan)
		VALUES ($1, $2, $3, $4, '{"stages":[]}')
		RETURNING %s`, agentRunColumns),
		idUserAgent, idProject, kind, constants.PhaseQueued,
	)
	run, err := scanAgentRun(row)
	if err != nil {
		return nil, err
	}
	r.agentRunsChanged(ctx, AgentRunChange{IdsRun: []int64{run.IdRun}})
	return run, nil
}

// SetChatProject gives a chat run the main project its conversation got after
// the first message (a chat may start without one).
func (r *AgentRunRepository) SetChatProject(ctx context.Context, idRun, idProject int64) error {
	tag, err := extctx.GetDb(ctx, r.pool).Exec(ctx, `
		UPDATE agent.run SET id_project = $2
		WHERE id_run = $1 AND kind = $3 AND id_project IS NULL`,
		idRun, idProject, constants.RunKindChat,
	)
	if err != nil {
		return fmt.Errorf("setting project of chat run %d: %w", idRun, err)
	}
	if tag.RowsAffected() > 0 {
		r.agentRunsChanged(ctx, AgentRunChange{IdsRun: []int64{idRun}})
	}
	return nil
}

func (r *AgentRunRepository) Insert(ctx context.Context, subject *model.AgentRun, stagePlan json.RawMessage) (*model.AgentRun, error) {
	return r.phaseWrite(ctx, func(ctx context.Context) (*model.AgentRun, error) {
		return r.insert(ctx, subject, stagePlan)
	})
}

func (r *AgentRunRepository) insert(ctx context.Context, subject *model.AgentRun, stagePlan json.RawMessage) (*model.AgentRun, error) {
	row := extctx.GetDb(ctx, r.pool).QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO agent.run (id_issue, id_release, id_user_agent, id_project, kind, phase, stage_plan)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING %s`, agentRunColumns),
		subject.IdIssue, subject.IdRelease, subject.IdUserAgent, subject.IdProject, subject.Kind, constants.PhaseQueued, stagePlan,
	)
	run, err := scanAgentRun(row)
	if err != nil {
		return nil, err
	}
	r.agentRunsChanged(ctx, AgentRunChange{IdsRun: []int64{run.IdRun}})
	r.transitionState(ctx, run, constants.PhaseQueued)
	return run, nil
}

func (r *AgentRunRepository) UpdateStagePlan(ctx context.Context, idRun int64, stagePlan json.RawMessage) (*model.AgentRun, error) {
	row := extctx.GetDb(ctx, r.pool).QueryRow(ctx, fmt.Sprintf(`
		UPDATE agent.run SET stage_plan = $2 WHERE id_run = $1
		RETURNING %s`, agentRunColumns),
		idRun, stagePlan,
	)
	run, err := scanAgentRun(row)
	if err != nil {
		return nil, err
	}
	r.agentRunsChanged(ctx, AgentRunChange{IdsRun: []int64{idRun}})
	return run, nil
}

// LoadActiveForUpdate locks and returns the run's non-terminal rows for an agent —
// the lock is held for the rest of the (caller's) transaction, so a concurrent
// phase transition can't slip in between the load and a cancel.
func (r *AgentRunRepository) LoadActiveForUpdate(ctx context.Context, idUserAgent int64) ([]*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, fmt.Sprintf(`
		SELECT %s FROM agent.run
		WHERE id_user_agent = $1
		  AND phase NOT IN ('done', 'failed', 'cancelled')
		ORDER BY created_at DESC
		FOR UPDATE`, agentRunColumns),
		idUserAgent,
	)
	if err != nil {
		return nil, fmt.Errorf("querying active runs by agent for update: %w", err)
	}
	defer rows.Close()
	var runs []*model.AgentRun
	for rows.Next() {
		run, scanErr := scanAgentRun(rows)
		if scanErr != nil {
			return nil, scanErr
		}
		runs = append(runs, run)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating active runs by agent for update: %w", err)
	}
	return runs, nil
}

// Locks the row for the rest of the transaction; use before a read-modify-write.
func (r *AgentRunRepository) LoadByIdForUpdate(ctx context.Context, idRun int64) (*model.AgentRun, error) {
	row := extctx.GetDb(ctx, r.pool).QueryRow(ctx, fmt.Sprintf(`
		SELECT %s FROM agent.run WHERE id_run = $1 FOR UPDATE`, agentRunColumns),
		idRun,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrRunNotFound
	}
	return run, err
}

func (r *AgentRunRepository) LoadById(ctx context.Context, idRun int64) (*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`
		SELECT %s FROM agent.run WHERE id_run = $1`, agentRunColumns),
		idRun,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrRunNotFound
	}
	return run, err
}

// SetRunToken binds a freshly minted run token to a run; it replaces the
// previous attempt's token.
func (r *AgentRunRepository) SetRunToken(ctx context.Context, idRun int64, hash []byte, expiresAt time.Time) error {
	tag, err := extctx.GetDb(ctx, r.pool).Exec(ctx, `
		UPDATE agent.run SET run_token_hash = $2, run_token_expires_at = $3
		WHERE id_run = $1`,
		idRun, hash, expiresAt,
	)
	if err != nil {
		return fmt.Errorf("setting run token of run %d: %w", idRun, err)
	}
	if tag.RowsAffected() == 0 {
		return ErrRunNotFound
	}
	return nil
}

// LoadByRunTokenHash returns the unfinished run holding this unexpired token while one
// of its tasks is active, or nil. A chat run may have no project, read as 0.
func (r *AgentRunRepository) LoadByRunTokenHash(ctx context.Context, hash []byte) (*model.AgentRun, error) {
	row := extctx.GetDb(ctx, r.pool).QueryRow(ctx, `
		SELECT r.id_run, r.id_issue, r.id_release, r.id_user_agent, coalesce(r.id_project, 0), r.kind, r.id_git_integration, r.base_branch,
		       r.phase, r.stage_plan, r.queue_position,
		       r.pr_url, r.pr_host_type, r.pr_id, r.branch_name, r.error_message,
		       r.approved_mockup_ref,
		       r.started_at, r.finished_at, r.created_at
		FROM agent.run r
		WHERE r.run_token_hash = $1
		  AND r.phase NOT IN ('done', 'failed', 'cancelled')
		  AND r.run_token_expires_at > now()
		  AND EXISTS (SELECT 1 FROM agent.task t WHERE t.id_run = r.id_run AND t.status = $2)`,
		hash, constants.TaskStatusActive,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return run, err
}

// ExpireRunToken ends the run token of an attempt that completed or failed, so it
// never works again even if the run gets a new active task.
func (r *AgentRunRepository) ExpireRunToken(ctx context.Context, idRun int64) error {
	if _, err := extctx.GetDb(ctx, r.pool).Exec(ctx, `
		UPDATE agent.run SET run_token_expires_at = now()
		WHERE id_run = $1 AND run_token_expires_at > now()`,
		idRun,
	); err != nil {
		return fmt.Errorf("expiring run token of run %d: %w", idRun, err)
	}
	return nil
}

// ExpireRunTokensOfAgent ends the run tokens of all the agent's runs.
func (r *AgentRunRepository) ExpireRunTokensOfAgent(ctx context.Context, idUserAgent int64) error {
	if _, err := extctx.GetDb(ctx, r.pool).Exec(ctx, `
		UPDATE agent.run SET run_token_expires_at = now()
		WHERE id_user_agent = $1 AND run_token_expires_at > now()`,
		idUserAgent,
	); err != nil {
		return fmt.Errorf("expiring run tokens of agent %d: %w", idUserAgent, err)
	}
	return nil
}

func (r *AgentRunRepository) LoadActiveByIssue(ctx context.Context, idIssue int64) (*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`
		SELECT %s FROM agent.run
		WHERE id_issue = $1
		  AND phase NOT IN ('done', 'failed', 'cancelled')
		ORDER BY created_at DESC
		LIMIT 1`, agentRunColumns),
		idIssue,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return run, err
}

func (r *AgentRunRepository) LoadActiveOfSubject(ctx context.Context, run *model.AgentRun) (*model.AgentRun, error) {
	if run.IdRelease != nil {
		return r.LoadActiveByRelease(ctx, *run.IdRelease)
	}
	return r.LoadActiveByIssue(ctx, *run.IdIssue)
}

func (r *AgentRunRepository) DeleteByRelease(ctx context.Context, idRelease int64) error {
	db := extctx.GetDb(ctx, r.pool)
	if _, err := db.Exec(ctx, `
		DELETE FROM agent.task WHERE id_run IN (SELECT id_run FROM agent.run WHERE id_release = $1)
	`, idRelease); err != nil {
		return fmt.Errorf("deleting release run tasks: %w", err)
	}
	rows, err := db.Query(ctx, `
		DELETE FROM agent.run WHERE id_release = $1 RETURNING id_run, kind, id_project, NULL::bigint
	`, idRelease)
	if err != nil {
		return fmt.Errorf("deleting release runs: %w", err)
	}
	deleted, err := collectDeletedAgentRuns(rows)
	if err != nil {
		return fmt.Errorf("deleting release runs: %w", err)
	}
	r.agentRunsChanged(ctx, AgentRunChange{Deleted: deleted})
	return nil
}

func (r *AgentRunRepository) LoadActiveByRelease(ctx context.Context, idRelease int64) (*model.AgentRun, error) {
	row := extctx.GetDb(ctx, r.pool).QueryRow(ctx, fmt.Sprintf(`
		SELECT %s FROM agent.run
		WHERE id_release = $1
		  AND phase NOT IN ('done', 'failed', 'cancelled')
		ORDER BY created_at DESC
		LIMIT 1`, agentRunColumns),
		idRelease,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return run, err
}

func (r *AgentRunRepository) LoadLatestByIssue(ctx context.Context, idIssue int64) (*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`
		SELECT %s FROM agent.run
		WHERE id_issue = $1
		ORDER BY created_at DESC
		LIMIT 1`, agentRunColumns),
		idIssue,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return run, err
}

func (r *AgentRunRepository) LoadLatestWithPrByIssue(ctx context.Context, idIssue int64) (*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`
		SELECT %s FROM agent.run
		WHERE id_issue = $1
		  AND pr_id <> ''
		  AND branch_name <> ''
		  AND id_git_integration IS NOT NULL
		ORDER BY created_at DESC, id_run DESC
		LIMIT 1`, agentRunColumns),
		idIssue,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return run, err
}

func (r *AgentRunRepository) LoadActiveByAgent(ctx context.Context, idUserAgent int64, phases []string) ([]*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	var rows pgx.Rows
	var err error
	if len(phases) > 0 {
		rows, err = db.Query(ctx, fmt.Sprintf(`
			SELECT %s FROM agent.run
			WHERE id_user_agent = $1
			  AND phase = ANY($2)
			ORDER BY created_at DESC`, agentRunColumns),
			idUserAgent, phases,
		)
	} else {
		rows, err = db.Query(ctx, fmt.Sprintf(`
			SELECT %s FROM agent.run
			WHERE id_user_agent = $1
			  AND phase NOT IN ('done', 'failed', 'cancelled')
			ORDER BY created_at DESC`, agentRunColumns),
			idUserAgent,
		)
	}
	if err != nil {
		return nil, fmt.Errorf("querying active runs by agent: %w", err)
	}
	defer rows.Close()

	var runs []*model.AgentRun
	for rows.Next() {
		run, scanErr := scanAgentRun(rows)
		if scanErr != nil {
			return nil, scanErr
		}
		runs = append(runs, run)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating active runs by agent: %w", err)
	}
	return runs, nil
}

func (r *AgentRunRepository) LoadActiveByAgentAndProject(ctx context.Context, idUserAgent, idProject int64) ([]*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, fmt.Sprintf(`
		SELECT %s FROM agent.run
		WHERE id_user_agent = $1
		  AND id_project = $2
		  AND phase NOT IN ('done', 'failed', 'cancelled')
		ORDER BY created_at DESC`, agentRunColumns),
		idUserAgent, idProject,
	)
	if err != nil {
		return nil, fmt.Errorf("querying active runs by agent and project: %w", err)
	}
	defer rows.Close()

	var runs []*model.AgentRun
	for rows.Next() {
		run, scanErr := scanAgentRun(rows)
		if scanErr != nil {
			return nil, scanErr
		}
		runs = append(runs, run)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating active runs by agent and project: %w", err)
	}
	return runs, nil
}

// LoadActiveAgentIds returns distinct id_user_agent for runs that are not terminal.
// Used by the scheduler to know which agents to consider on each tick. Agents whose
// user account is disabled are excluded: a disabled agent gets no new dispatches
// (runs already in flight are left to finish or be cancelled explicitly).
func (r *AgentRunRepository) LoadActiveAgentIds(ctx context.Context) ([]int64, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		SELECT DISTINCT id_user_agent
		FROM agent.run
		JOIN users.user u ON u.id_user = agent.run.id_user_agent AND u.is_active = TRUE
		WHERE phase NOT IN ('done', 'failed', 'cancelled')`)
	if err != nil {
		return nil, fmt.Errorf("querying active agent ids: %w", err)
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if scanErr := rows.Scan(&id); scanErr != nil {
			return nil, fmt.Errorf("scanning active agent id: %w", scanErr)
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating active agent ids: %w", err)
	}
	return ids, nil
}

// LoadNextEligible returns the next run for an agent needing a stage dispatched. Order:
// chat turns first, then manual queue_position ASC NULLS LAST, then severity order_rank ASC (lower = higher
// priority), then created_at ASC. Excludes passive (awaiting_*) and terminal phases,
// which wait for user action before the scheduler can act again.
//
// Columns are r.-qualified because the JOIN exposes id_issue on both agent.run and
// issues.issue, making the bare list ambiguous.
func (r *AgentRunRepository) LoadNextEligible(ctx context.Context, idUserAgent int64) (*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	// order_rank lives on projects.project_issue_severity, not issues.severity, so we
	// join through it. Issues without severity get a sentinel rank to sort last.
	row := db.QueryRow(ctx, `
		SELECT r.id_run, r.id_issue, r.id_release, r.id_user_agent, coalesce(r.id_project, 0), r.kind, r.id_git_integration, r.base_branch,
		       r.phase, r.stage_plan, r.queue_position,
		       r.pr_url, r.pr_host_type, r.pr_id, r.branch_name, r.error_message,
		       r.approved_mockup_ref,
		       r.started_at, r.finished_at, r.created_at
		FROM agent.run r
		LEFT JOIN issues.issue i ON i.id_issue = r.id_issue
		LEFT JOIN projects.project_issue_severity pis
		       ON pis.id_severity = i.id_severity
		      AND pis.id_project = r.id_project
		WHERE r.id_user_agent = $1
		  AND r.phase IN ('queued', 'in_progress')
		  AND (r.id_issue IS NULL OR i.assigned_to = r.id_user_agent)
		ORDER BY (r.kind = ANY($2::text[])) DESC,
		         r.queue_position ASC NULLS LAST,
		         COALESCE(pis.order_rank, 1000000) ASC,
		         r.created_at ASC
		LIMIT 1`,
		idUserAgent, constants.PrivateRunKinds,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return run, err
}

// ReassignAgent re-points a non-terminal run to a different executor agent for manual
// hand-off/resume: completed stages are preserved and the scheduler routes the next
// stage to the new agent's gateway. The run token ends, as it authenticates the run's
// agent. Returns nil if the run is already terminal.
func (r *AgentRunRepository) ReassignAgent(ctx context.Context, idRun, idUserAgent int64) (*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`
		UPDATE agent.run
		SET id_user_agent = $2, run_token_expires_at = least(run_token_expires_at, now())
		WHERE id_run = $1 AND phase NOT IN ('done', 'failed', 'cancelled')
		RETURNING %s`, agentRunColumns),
		idRun, idUserAgent,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	r.agentRunsChanged(ctx, AgentRunChange{IdsRun: []int64{idRun}})
	return run, nil
}

// TransitionPhase atomically transitions the run phase and writes a run_event. A terminal phase
// ends the run token for good, so leaving that phase again does not revive it.
// Returns ErrPhaseMismatch if the current phase != fromPhase.
func (r *AgentRunRepository) TransitionPhase(
	ctx context.Context,
	idRun int64,
	fromPhase, toPhase, actorType string,
	idUser *int64,
	reason string,
) (*model.AgentRun, error) {
	return r.phaseWrite(ctx, func(ctx context.Context) (*model.AgentRun, error) {
		return r.transitionPhase(ctx, idRun, fromPhase, toPhase, actorType, idUser, reason)
	})
}

func (r *AgentRunRepository) transitionPhase(
	ctx context.Context,
	idRun int64,
	fromPhase, toPhase, actorType string,
	idUser *int64,
	reason string,
) (*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)

	var finishedAt *time.Time
	if constants.TerminalPhases[toPhase] {
		now := time.Now()
		finishedAt = &now
	}
	var startedAt *time.Time
	if toPhase == constants.PhaseInProgress {
		now := time.Now()
		startedAt = &now
	}

	row := db.QueryRow(ctx, fmt.Sprintf(`
		UPDATE agent.run
		SET phase = $3,
		    started_at  = COALESCE(started_at, $4),
		    finished_at = CASE WHEN $5::timestamptz IS NULL THEN NULL ELSE COALESCE(finished_at, $5) END,
		    run_token_expires_at = CASE WHEN $5::timestamptz IS NULL THEN run_token_expires_at ELSE least(run_token_expires_at, now()) END
		WHERE id_run = $1 AND phase = $2
		RETURNING %s`, agentRunColumns),
		idRun, fromPhase, toPhase, startedAt, finishedAt,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrPhaseMismatch
	}
	if err != nil {
		return nil, err
	}

	if err := r.insertPhaseEvent(ctx, idRun, fromPhase, toPhase, actorType, idUser, reason); err != nil {
		return run, err
	}

	r.transitionState(ctx, run, toPhase)

	return run, nil
}

// insertPhaseEvent must record every phase change, or the activity of the agents misses it.
func (r *AgentRunRepository) insertPhaseEvent(ctx context.Context, idRun int64, fromPhase, toPhase, actorType string, idUser *int64, reason string) error {
	var idEvent int64
	err := extctx.GetDb(ctx, r.pool).QueryRow(ctx, `
		INSERT INTO agent.run_event (id_run, from_phase, to_phase, actor_type, id_user, reason)
		VALUES ($1, $2, $3, $4, $5, nullif($6, ''))
		RETURNING id_event`,
		idRun, fromPhase, toPhase, actorType, idUser, reason,
	).Scan(&idEvent)
	if err != nil {
		return fmt.Errorf("inserting run event: %w", err)
	}
	r.agentRunsChanged(ctx, AgentRunChange{IdsRun: []int64{idRun}})
	if r.eventListener != nil {
		extctx.AfterCommit(ctx, func(ctx context.Context) { r.eventListener.AgentRunEventCommitted(ctx, idEvent) })
	}
	return nil
}

func (r *AgentRunRepository) SetQueuePosition(ctx context.Context, idRun int64, position int) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx,
		`UPDATE agent.run SET queue_position = $2 WHERE id_run = $1`,
		idRun, position,
	)
	if err != nil {
		return fmt.Errorf("setting queue position: %w", err)
	}
	return nil
}

// SetPrInfo writes PR fields onto the run and transitions in_progress → pr_open
// atomically. Returns ErrPhaseMismatch if the run is not currently in_progress.
func (r *AgentRunRepository) SetPrInfo(ctx context.Context, idRun int64, dto model.SetRunPrReq) (*model.AgentRun, error) {
	return r.SetPrInfoFrom(ctx, idRun, dto, constants.PhaseInProgress)
}

// SetPrInfoFrom writes PR info and moves the run to pr_open from fromPhase, clearing any
// stale failure stamp (finished_at, error_message). fromPhase is `in_progress` for a
// normal completion, or `failed` when reconciling a crash-orphaned run: a
// still-live gateway's late completion is accepted instead of rolled back. Returns
// ErrPhaseMismatch if the run is no longer at fromPhase (e.g. a concurrent Restart),
// which the caller treats as a no-op.
func (r *AgentRunRepository) SetPrInfoFrom(ctx context.Context, idRun int64, dto model.SetRunPrReq, fromPhase string) (*model.AgentRun, error) {
	return r.phaseWrite(ctx, func(ctx context.Context) (*model.AgentRun, error) {
		return r.setPrInfoFrom(ctx, idRun, dto, fromPhase)
	})
}

func (r *AgentRunRepository) setPrInfoFrom(ctx context.Context, idRun int64, dto model.SetRunPrReq, fromPhase string) (*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`
		UPDATE agent.run
		SET pr_url = $2, pr_id = $3, pr_host_type = $4, branch_name = $5, id_git_integration = $6,
		    phase = $7, finished_at = NULL, error_message = NULL
		WHERE id_run = $1 AND phase = $8
		RETURNING %s`, agentRunColumns),
		idRun, dto.PrUrl, dto.PrId, dto.PrHostType, dto.BranchName, dto.IdGitIntegration,
		constants.PhasePrOpen, fromPhase,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrPhaseMismatch
	}
	// A competing active run (e.g. concurrent Restart) makes pr_open violate
	// agent_run_one_active_per_issue → treat as a superseded phase mismatch, not an error.
	if isUniqueViolation(err) {
		return nil, ErrPhaseMismatch
	}
	if err != nil {
		return nil, err
	}

	if err := r.insertPhaseEvent(ctx, idRun, fromPhase, constants.PhasePrOpen, constants.ActorTypeAgent, nil, constants.RunEventPrOpened); err != nil {
		return run, err
	}

	r.transitionState(ctx, run, constants.PhasePrOpen)

	return run, nil
}

// ReconcileToPhase moves a run from fromPhase to a non-terminal toPhase, clearing a
// stale failure stamp (finished_at, error_message). Reconciles a crash-orphaned run
// whose late non-PR stage completion advances the pipeline. Returns
// ErrPhaseMismatch on a concurrent move (e.g. Restart) — a no-op for the caller. toPhase
// must be non-terminal (caller guarantees this via decideNextRunPhase).
func (r *AgentRunRepository) ReconcileToPhase(ctx context.Context, idRun int64, fromPhase, toPhase, actorType, reason string) (*model.AgentRun, error) {
	return r.phaseWrite(ctx, func(ctx context.Context) (*model.AgentRun, error) {
		return r.reconcileToPhase(ctx, idRun, fromPhase, toPhase, actorType, reason)
	})
}

func (r *AgentRunRepository) reconcileToPhase(ctx context.Context, idRun int64, fromPhase, toPhase, actorType, reason string) (*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	row := db.QueryRow(ctx, fmt.Sprintf(`
		UPDATE agent.run
		SET phase = $3, finished_at = NULL, error_message = NULL
		WHERE id_run = $1 AND phase = $2
		RETURNING %s`, agentRunColumns),
		idRun, fromPhase, toPhase,
	)
	run, err := scanAgentRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrPhaseMismatch
	}
	// A competing active run makes toPhase violate agent_run_one_active_per_issue →
	// superseded phase mismatch, not a hard error.
	if isUniqueViolation(err) {
		return nil, ErrPhaseMismatch
	}
	if err != nil {
		return nil, err
	}

	if err := r.insertPhaseEvent(ctx, idRun, fromPhase, toPhase, actorType, nil, reason); err != nil {
		return run, err
	}

	r.transitionState(ctx, run, toPhase)

	return run, nil
}

func (r *AgentRunRepository) SetGitIntegrationAndBaseBranch(ctx context.Context, idRun, idGitIntegration int64, baseBranch string) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx,
		`UPDATE agent.run SET id_git_integration = $2, base_branch = $3 WHERE id_run = $1`,
		idRun, idGitIntegration, baseBranch,
	)
	if err != nil {
		return fmt.Errorf("setting run repo: %w", err)
	}
	return nil
}

func (r *AgentRunRepository) SetErrorMessage(ctx context.Context, idRun int64, msg string) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx,
		`UPDATE agent.run SET error_message = $2 WHERE id_run = $1`,
		idRun, msg,
	)
	if err != nil {
		return fmt.Errorf("setting run error message: %w", err)
	}
	return nil
}

// SetApprovedMockupRef records which mockup the user chose when a design stage had
// multiple ```mockup blocks. Drives the selected/rejected badges on reload and feeds
// into the next stage's prompt.
func (r *AgentRunRepository) SetApprovedMockupRef(ctx context.Context, idRun int64, ref string) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx,
		`UPDATE agent.run SET approved_mockup_ref = $2 WHERE id_run = $1`,
		idRun, ref,
	)
	if err != nil {
		return fmt.Errorf("setting run approved mockup ref: %w", err)
	}
	return nil
}

func (r *AgentRunRepository) LoadEvents(ctx context.Context, idRun int64) ([]*model.AgentRunEvent, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		SELECT id_event, id_run, from_phase, to_phase, actor_type, id_user, reason, payload, created_at
		FROM agent.run_event
		WHERE id_run = $1
		ORDER BY created_at ASC`,
		idRun,
	)
	if err != nil {
		return nil, fmt.Errorf("querying run events: %w", err)
	}
	defer rows.Close()

	var events []*model.AgentRunEvent
	for rows.Next() {
		ev := &model.AgentRunEvent{}
		if scanErr := rows.Scan(
			&ev.IdEvent, &ev.IdRun, &ev.FromPhase, &ev.ToPhase,
			&ev.ActorType, &ev.IdUser, &ev.Reason, &ev.Payload, &ev.CreatedAt,
		); scanErr != nil {
			return nil, fmt.Errorf("scanning run event: %w", scanErr)
		}
		events = append(events, ev)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating run events: %w", err)
	}
	return events, nil
}

func (r *AgentRunRepository) InsertEvent(
	ctx context.Context,
	idRun int64,
	fromPhase, toPhase, actorType string,
	idUser *int64,
	reason string,
	payload any,
) error {
	payloadJSON, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("marshalling run event payload: %w", err)
	}
	db := extctx.GetDb(ctx, r.pool)
	var fromPtr, toPtr, reasonPtr *string
	if fromPhase != "" {
		fromPtr = &fromPhase
	}
	if toPhase != "" {
		toPtr = &toPhase
	}
	if reason != "" {
		reasonPtr = &reason
	}
	_, err = db.Exec(ctx, `
		INSERT INTO agent.run_event (id_run, from_phase, to_phase, actor_type, id_user, reason, payload)
		VALUES ($1, $2, $3, $4, $5, $6, $7)`,
		idRun, fromPtr, toPtr, actorType, idUser, reasonPtr, payloadJSON,
	)
	if err != nil {
		return fmt.Errorf("inserting run event: %w", err)
	}
	return nil
}

func (r *AgentRunRepository) CountEvents(ctx context.Context, idRun int64) (int64, error) {
	db := extctx.GetDb(ctx, r.pool)
	var count int64
	err := db.QueryRow(ctx,
		`SELECT COUNT(*) FROM agent.run_event WHERE id_run = $1`,
		idRun,
	).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("counting run events: %w", err)
	}
	return count, nil
}

// LoadPrOpenRuns returns runs in pr_open phase that have a pr_id set, for the merge poller.
func (r *AgentRunRepository) LoadPrOpenRuns(ctx context.Context, limit int) ([]*model.AgentRun, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, fmt.Sprintf(`
		SELECT %s FROM agent.run
		WHERE phase = 'pr_open' AND pr_id IS NOT NULL
		ORDER BY id_run
		LIMIT $1`, agentRunColumns),
		limit,
	)
	if err != nil {
		return nil, fmt.Errorf("querying pr-open runs: %w", err)
	}
	defer rows.Close()

	var runs []*model.AgentRun
	for rows.Next() {
		run, scanErr := scanAgentRun(rows)
		if scanErr != nil {
			return nil, scanErr
		}
		runs = append(runs, run)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating pr-open runs: %w", err)
	}
	return runs, nil
}
