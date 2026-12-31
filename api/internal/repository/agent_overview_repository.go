package repository

import (
	"context"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5/pgxpool"
)

type AgentOverviewRepository struct {
	pool *pgxpool.Pool
}

func NewAgentOverviewRepository(pool *pgxpool.Pool) *AgentOverviewRepository {
	return &AgentOverviewRepository{pool: pool}
}

func (r *AgentOverviewRepository) Load(ctx context.Context, idProject int64) ([]*model.AgentOverview, error) {
	db := extctx.GetDb(ctx, r.pool)

	// Project members only: an instance-wide list would tell a member which agents
	// exist in projects they cannot see.
	rows, err := db.Query(ctx, `
		SELECT usr.id_user
		FROM users.user usr
		WHERE usr.is_agent
		  AND usr.is_active
		  AND (
			usr.id_user IN (
				SELECT pru.id_user 
				FROM projects.project_user pru 
				WHERE pru.id_project = $1
			) OR usr.id_user IN (
				SELECT ust.id_user
				FROM projects.project_team prt
				INNER JOIN users.user_team ust ON ust.id_team = prt.id_team
				WHERE prt.id_project = $1
			)
		  )
		ORDER BY usr.id_user
	`, idProject)
	if err != nil {
		return nil, fmt.Errorf("querying agent users: %w", err)
	}
	byAgent := map[int64]*model.AgentOverview{}
	var out []*model.AgentOverview
	for rows.Next() {
		var idUser int64
		if err := rows.Scan(&idUser); err != nil {
			rows.Close()
			return nil, fmt.Errorf("scanning agent user: %w", err)
		}
		entry := &model.AgentOverview{IdUserAgent: idUser, QueuedIdsIssuePublic: []int64{}}
		byAgent[idUser] = entry
		out = append(out, entry)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating agent users: %w", err)
	}
	if len(out) == 0 {
		return nil, nil
	}

	if err := r.applyActive(ctx, idProject, byAgent); err != nil {
		return nil, err
	}
	if err := r.applyQueue(ctx, idProject, byAgent); err != nil {
		return nil, err
	}
	if err := r.applyCompletedToday(ctx, byAgent); err != nil {
		return nil, err
	}
	if err := r.applyTaskCounters(ctx, byAgent); err != nil {
		return nil, err
	}
	if err := r.applyAvgDuration(ctx, byAgent); err != nil {
		return nil, err
	}
	return out, nil
}

// applyActive marks agents running a stage. A chat turn makes the agent busy but
// never shows as its current work: conversations are private to their owner.
func (r *AgentOverviewRepository) applyActive(ctx context.Context, idProject int64, byAgent map[int64]*model.AgentOverview) error {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT t.id_user_agent, t.stage, r.kind, r.id_project, i.id_issue_public, rel.name
		FROM agent.task t
		JOIN agent.run r ON r.id_run = t.id_run
		LEFT JOIN issues.issue i ON i.id_issue = r.id_issue
		LEFT JOIN issues.release rel ON rel.id_release = r.id_release
		WHERE t.status = $1
	`, constants.TaskStatusActive)
	if err != nil {
		return fmt.Errorf("querying active tasks: %w", err)
	}
	defer rows.Close()

	viewer := model.RunViewer{IdsProject: []int64{idProject}}
	for rows.Next() {
		var idUserAgent int64
		var idRunProject, idIssuePublic *int64
		var releaseName *string
		var stage, kind string
		if err := rows.Scan(&idUserAgent, &stage, &kind, &idRunProject, &idIssuePublic, &releaseName); err != nil {
			return fmt.Errorf("scanning active task: %w", err)
		}
		entry, ok := byAgent[idUserAgent]
		if !ok {
			continue
		}
		entry.IsBusy = true
		if viewer.Access(model.RunSubject{Kind: kind, IdProject: idRunProject}) == model.RunAccessFull {
			entry.Current = &model.AgentCurrentRun{IdIssuePublic: idIssuePublic, ReleaseName: releaseName, Stage: stage}
		}
	}
	return rows.Err()
}

// applyQueue counts queued issue and release runs; queued chat turns stay private.
func (r *AgentOverviewRepository) applyQueue(ctx context.Context, idProject int64, byAgent map[int64]*model.AgentOverview) error {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT r.id_user_agent, r.id_project, i.id_issue_public
		FROM agent.run r
		LEFT JOIN issues.issue i ON i.id_issue = r.id_issue
		WHERE r.phase = $1
		  AND r.kind <> ALL($2::text[])
		  AND (r.id_issue IS NULL OR i.assigned_to = r.id_user_agent)
		ORDER BY r.created_at
	`, constants.PhaseQueued, constants.PrivateRunKinds)
	if err != nil {
		return fmt.Errorf("querying queued runs: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var idUserAgent, idRunProject int64
		var idIssuePublic *int64
		if err := rows.Scan(&idUserAgent, &idRunProject, &idIssuePublic); err != nil {
			return fmt.Errorf("scanning queued run: %w", err)
		}
		entry, ok := byAgent[idUserAgent]
		if !ok {
			continue
		}
		entry.QueueCount++
		if idRunProject == idProject && idIssuePublic != nil {
			entry.QueuedIdsIssuePublic = append(entry.QueuedIdsIssuePublic, *idIssuePublic)
		}
	}
	return rows.Err()
}

func (r *AgentOverviewRepository) applyCompletedToday(ctx context.Context, byAgent map[int64]*model.AgentOverview) error {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT id_user_agent, COUNT(*)
		FROM agent.run
		WHERE phase = $1 AND finished_at >= date_trunc('day', now())
		GROUP BY id_user_agent
	`, constants.PhaseDone)
	if err != nil {
		return fmt.Errorf("querying completed runs: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var idUserAgent int64
		var count int
		if err := rows.Scan(&idUserAgent, &count); err != nil {
			return fmt.Errorf("scanning completed run count: %w", err)
		}
		if entry, ok := byAgent[idUserAgent]; ok {
			entry.CompletedToday = count
		}
	}
	return rows.Err()
}

// applyTaskCounters sums the agent's tokens over every task, chat turns included, but counts
// failed attempts of issue and release stages only.
func (r *AgentOverviewRepository) applyTaskCounters(ctx context.Context, byAgent map[int64]*model.AgentOverview) error {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT t.id_user_agent,
		       COALESCE(SUM(t.tokens_used), 0),
		       COUNT(*) FILTER (WHERE t.status = $1 AND r.kind <> ALL($2::text[]))
		FROM agent.task t
		JOIN agent.run r ON r.id_run = t.id_run
		WHERE t.created_at >= now() - interval '7 days'
		GROUP BY t.id_user_agent
	`, constants.TaskStatusFailed, constants.PrivateRunKinds)
	if err != nil {
		return fmt.Errorf("querying task counters: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var idUserAgent, tokens int64
		var failed int
		if err := rows.Scan(&idUserAgent, &tokens, &failed); err != nil {
			return fmt.Errorf("scanning task counters: %w", err)
		}
		if entry, ok := byAgent[idUserAgent]; ok {
			entry.Tokens7d = tokens
			entry.FailedAttempts7d = failed
		}
	}
	return rows.Err()
}

func (r *AgentOverviewRepository) applyAvgDuration(ctx context.Context, byAgent map[int64]*model.AgentOverview) error {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT id_user_agent,
		       AVG(EXTRACT(EPOCH FROM (finished_at - started_at)) * 1000)::bigint
		FROM agent.run
		WHERE phase = $1 AND finished_at >= now() - interval '7 days' AND started_at IS NOT NULL
		GROUP BY id_user_agent
	`, constants.PhaseDone)
	if err != nil {
		return fmt.Errorf("querying average run duration: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var idUserAgent int64
		var avgMs *int64
		if err := rows.Scan(&idUserAgent, &avgMs); err != nil {
			return fmt.Errorf("scanning average run duration: %w", err)
		}
		if entry, ok := byAgent[idUserAgent]; ok {
			entry.AvgRunDurationMs7d = avgMs
		}
	}
	return rows.Err()
}
