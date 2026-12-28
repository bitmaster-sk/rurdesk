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

// LoadAgentIds returns the active agents that are members of any of the projects, directly or through a team.
func (r *AgentFleetRepository) LoadAgentIds(ctx context.Context, idsProject []int64) ([]int64, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT usr.id_user
		FROM users.user usr
		WHERE usr.is_agent
		  AND usr.is_active
		  AND (
			usr.id_user IN (
				SELECT pru.id_user
				FROM projects.project_user pru
				WHERE pru.id_project = ANY($1)
			) OR usr.id_user IN (
				SELECT ust.id_user
				FROM projects.project_team prt
				INNER JOIN users.user_team ust ON ust.id_team = prt.id_team
				WHERE prt.id_project = ANY($1)
			)
		  )
		ORDER BY usr.id_user
	`, idsProject)
	if err != nil {
		return nil, fmt.Errorf("querying fleet agents: %w", err)
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return nil, fmt.Errorf("reading fleet agents: %w", err)
	}
	return ids, nil
}

// LoadRuns returns the runs the agents execute and their runs that wait for a person. It applies
// no access rules: the caller must filter the runs by what the viewer may see.
func (r *AgentFleetRepository) LoadRuns(ctx context.Context, idsUserAgent []int64) ([]*model.AgentFleetRun, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		WITH fleet_run AS (
			SELECT t.id_run, t.id_user_agent, t.stage, true AS is_executing
			FROM agent.task t
			WHERE t.status = $2 AND t.id_user_agent = ANY($1)
			UNION ALL
			SELECT r.id_run, r.id_user_agent, coalesce(last_task.stage, ''), false
			FROM agent.run r
			LEFT JOIN LATERAL (
				SELECT t.stage FROM agent.task t WHERE t.id_run = r.id_run ORDER BY t.id_task DESC LIMIT 1
			) last_task ON true
			WHERE r.id_user_agent = ANY($1) AND r.kind <> $3 AND r.phase IN ($4, $5)
		)
		SELECT fr.id_run, fr.id_user_agent, r.kind, r.id_project, r.phase, fr.is_executing, fr.stage,
		       r.id_issue IS NOT NULL, i.id_issue_public, i.title, i.assigned_to, coalesce(st.final, false),
		       rel.name, conv.id_user
		FROM fleet_run fr
		JOIN agent.run r ON r.id_run = fr.id_run
		LEFT JOIN issues.issue i ON i.id_issue = r.id_issue
		LEFT JOIN issues.state st ON st.id_state = i.id_state
		LEFT JOIN issues.release rel ON rel.id_release = r.id_release
		LEFT JOIN agent.conversation conv ON conv.id_run = r.id_run
		ORDER BY fr.id_run
	`, idsUserAgent, constants.TaskStatusActive, constants.RunKindChat, constants.PhaseAwaitingInput, constants.PhaseAwaitingApproval)
	if err != nil {
		return nil, fmt.Errorf("querying fleet runs: %w", err)
	}
	runs, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (*model.AgentFleetRun, error) {
		run := &model.AgentFleetRun{}
		err := row.Scan(&run.IdRun, &run.IdUserAgent, &run.Kind, &run.IdProject, &run.Phase, &run.IsExecuting, &run.Stage,
			&run.HasIssue, &run.IdIssuePublic, &run.IssueTitle, &run.IdAssignee, &run.IsIssueFinal,
			&run.ReleaseName, &run.IdOwner)
		return run, err
	})
	if err != nil {
		return nil, fmt.Errorf("reading fleet runs: %w", err)
	}
	return runs, nil
}
