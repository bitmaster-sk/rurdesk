package repository

import (
	"context"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type AgentFleetRepository struct {
	pool *pgxpool.Pool
}

func NewAgentFleetRepository(pool *pgxpool.Pool) *AgentFleetRepository {
	return &AgentFleetRepository{pool: pool}
}

// runSubjectJoins adds what a run r is about, and the phase its last failure came from.
const runSubjectJoins = `
		LEFT JOIN issues.issue i ON i.id_issue = r.id_issue
		LEFT JOIN issues.state st ON st.id_state = i.id_state
		LEFT JOIN issues.release rel ON rel.id_release = r.id_release
		LEFT JOIN agent.conversation conv ON conv.id_run = r.id_run
		LEFT JOIN issues.report rep ON rep.id_report = conv.id_report
		LEFT JOIN LATERAL (
			SELECT e.from_phase
			FROM agent.run_event e
			WHERE e.id_run = r.id_run AND e.to_phase = 'failed'
			ORDER BY e.created_at DESC, e.id_event DESC
			LIMIT 1
		) last_failure ON r.phase = 'failed'`

func (r *AgentFleetRepository) LoadAgentProjects(ctx context.Context, idsProject []int64) ([]model.AgentProject, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT usr.id_user, member.id_project
		FROM (
			SELECT pru.id_user, pru.id_project
			FROM projects.project_user pru
			WHERE pru.id_project = ANY($1)
			UNION
			SELECT ust.id_user, prt.id_project
			FROM projects.project_team prt
			INNER JOIN users.user_team ust ON ust.id_team = prt.id_team
			WHERE prt.id_project = ANY($1)
		) member
		INNER JOIN users.user usr ON usr.id_user = member.id_user
		WHERE usr.is_agent AND usr.is_active
		ORDER BY usr.id_user, member.id_project
	`, idsProject)
	if err != nil {
		return nil, fmt.Errorf("querying fleet agents: %w", err)
	}
	agents, err := pgx.CollectRows(rows, pgx.RowToStructByPos[model.AgentProject])
	if err != nil {
		return nil, fmt.Errorf("reading fleet agents: %w", err)
	}
	return agents, nil
}

// LoadRuns returns the runs the agents execute and those that are queued, wait for a person or have a
// failure nobody has dealt with. The caller must filter the runs by what the viewer may see.
func (r *AgentFleetRepository) LoadRuns(ctx context.Context, idsUserAgent []int64) ([]*model.AgentFleetRun, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		WITH fleet_run AS (
			SELECT t.id_run, t.id_user_agent, true AS is_executing, t.stage,
			       coalesce(t.last_heartbeat_at, t.started_at) < now() - $7::interval AS is_stale
			FROM agent.task t
			WHERE t.status = $2 AND t.id_user_agent = ANY($1)
			UNION ALL
			SELECT r.id_run, r.id_user_agent, false, NULL, false
			FROM agent.run r
			WHERE r.id_user_agent = ANY($1) AND r.kind <> ALL($3::text[]) AND r.phase = ANY($8)
			  AND NOT EXISTS (SELECT 1 FROM agent.task t WHERE t.id_run = r.id_run AND t.status = $2)
			UNION ALL
			SELECT r.id_run, r.id_user_agent, false, NULL, false
			FROM agent.run r
			LEFT JOIN issues.issue i ON i.id_issue = r.id_issue
			LEFT JOIN issues.state st ON st.id_state = i.id_state
			LEFT JOIN issues.release rel ON rel.id_release = r.id_release
			WHERE r.id_user_agent = ANY($1) AND r.kind <> ALL($3::text[]) AND r.phase = $4
			  AND ((i.assigned_to = r.id_user_agent AND NOT coalesce(st.final, false)) OR rel.status = $6)
			  AND NOT EXISTS (
				SELECT 1 FROM agent.run newer
				WHERE newer.id_issue = r.id_issue AND (newer.created_at, newer.id_run) > (r.created_at, r.id_run)
			  )
			  AND NOT EXISTS (
				SELECT 1 FROM agent.run newer
				WHERE newer.id_release = r.id_release AND (newer.created_at, newer.id_run) > (r.created_at, r.id_run)
			  )
		)
		SELECT fr.id_run, fr.id_user_agent, r.kind, r.id_project, r.phase, fr.is_executing,
		       coalesce(fr.stage, last_task.stage, ''), coalesce(fr.is_stale, false),
		       last_failure.from_phase IS NOT DISTINCT FROM $5,
		       r.id_issue IS NOT NULL, i.id_issue_public, i.title, i.assigned_to, coalesce(st.final, false),
		       rel.id_release, rel.name, conv.id_user, conv.id_conversation, conv.title, conv.id_report, rep.name
		FROM fleet_run fr
		JOIN agent.run r ON r.id_run = fr.id_run`+runSubjectJoins+`
		LEFT JOIN LATERAL (
			SELECT t.stage FROM agent.task t WHERE t.id_run = fr.id_run ORDER BY t.id_task DESC LIMIT 1
		) last_task ON fr.stage IS NULL
		ORDER BY fr.id_run
	`, idsUserAgent, constants.TaskStatusActive, constants.PrivateRunKinds, constants.PhaseFailed, constants.PhasePrOpen,
		constants.ReleaseStatusDraft, constants.StaleHeartbeatAge, []string{
			constants.PhaseQueued, constants.PhaseInProgress, constants.PhaseAwaitingInput,
			constants.PhaseAwaitingApproval, constants.PhasePrOpen,
		})
	if err != nil {
		return nil, fmt.Errorf("querying fleet runs: %w", err)
	}
	runs, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (*model.AgentFleetRun, error) {
		run := &model.AgentFleetRun{}
		err := row.Scan(&run.IdRun, &run.IdUserAgent, &run.Kind, &run.IdProject, &run.Phase, &run.IsExecuting, &run.Stage,
			&run.IsStale, &run.IsPrClosed,
			&run.HasIssue, &run.IdIssuePublic, &run.IssueTitle, &run.IdAssignee, &run.IsIssueFinal,
			&run.IdRelease, &run.ReleaseName, &run.IdOwner, &run.IdConversation, &run.ConversationTitle,
			&run.IdReport, &run.ReportName)
		return run, err
	})
	if err != nil {
		return nil, fmt.Errorf("reading fleet runs: %w", err)
	}
	return runs, nil
}

// LoadAttempts returns the attempts of the runs by run, of a private run only the active one.
func (r *AgentFleetRepository) LoadAttempts(ctx context.Context, idsRun []int64) (map[int64][]model.TaskAttempt, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT t.id_run, t.id_user_agent, t.stage, t.attempt_no, t.status, t.created_at, t.started_at, t.finished_at,
		       t.cost_usd, t.cost_estimated
		FROM agent.task t
		JOIN agent.run r ON r.id_run = t.id_run
		WHERE t.id_run = ANY($1) AND (t.status = $2 OR r.kind <> ALL($3::text[]))
		ORDER BY t.id_task
	`, idsRun, constants.TaskStatusActive, constants.PrivateRunKinds)
	if err != nil {
		return nil, fmt.Errorf("querying fleet attempts: %w", err)
	}
	attempts := map[int64][]model.TaskAttempt{}
	var idRun int64
	var attempt model.TaskAttempt
	_, err = pgx.ForEachRow(rows, []any{&idRun, &attempt.IdUserAgent, &attempt.Stage, &attempt.AttemptNo, &attempt.Status,
		&attempt.CreatedAt, &attempt.StartedAt, &attempt.FinishedAt, &attempt.CostUsd, &attempt.CostEstimated}, func() error {
		attempts[idRun] = append(attempts[idRun], attempt)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("reading fleet attempts: %w", err)
	}
	return attempts, nil
}
