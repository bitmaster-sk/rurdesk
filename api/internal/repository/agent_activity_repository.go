package repository

import (
	"context"
	"fmt"
	"strings"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type AgentActivityRepository struct {
	pool *pgxpool.Pool
}

func NewAgentActivityRepository(pool *pgxpool.Pool) *AgentActivityRepository {
	return &AgentActivityRepository{pool: pool}
}

// LoadActivityEvents returns the events of the projects from the newest one.
func (r *AgentActivityRepository) LoadActivityEvents(ctx context.Context, idsProject []int64, filter model.AgentActivityFilter) ([]*model.AgentActivityEvent, error) {
	args := []any{idsProject}
	conditions := []string{"r.id_project = ANY($1)"}
	add := func(condition string, value any) {
		args = append(args, value)
		conditions = append(conditions, strings.ReplaceAll(condition, "$?", fmt.Sprintf("$%d", len(args))))
	}
	if filter.IdEventBefore != nil {
		add("e.id_event < $?", *filter.IdEventBefore)
	}
	if filter.IdUserAgent != nil {
		// The runs of the agent are narrowed first, otherwise a rare agent makes the query read the whole log.
		add(`r.id_run IN (
			SELECT id_run FROM agent.run WHERE id_user_agent = $?
			UNION
			SELECT id_run FROM agent.task WHERE id_user_agent = $?
		)`, *filter.IdUserAgent)
		add("coalesce(performed.id_user_agent, r.id_user_agent) = $?", *filter.IdUserAgent)
	}
	return r.loadEvents(ctx, strings.Join(conditions, " AND "), args, filter.Limit)
}

// LoadActivityEvent returns nil for an event that does not belong to the activity or no longer exists.
func (r *AgentActivityRepository) LoadActivityEvent(ctx context.Context, idEvent int64) (*model.AgentActivityEvent, error) {
	events, err := r.loadEvents(ctx, "e.id_event = $1", []any{idEvent}, 1)
	if err != nil || len(events) == 0 {
		return nil, err
	}
	return events[0], nil
}

// loadEvents leaves out private runs, replaced models and completed pickups. An event belongs to the
// agent of the latest task it could follow; a queued run belongs to the agent that takes it up.
func (r *AgentActivityRepository) loadEvents(ctx context.Context, condition string, args []any, limit int) ([]*model.AgentActivityEvent, error) {
	first := len(args) + 1
	args = append(args, constants.PrivateRunKinds, constants.RunEventModelFallback, constants.PhaseQueued,
		constants.PhaseInProgress, constants.ActorTypeAgent, constants.StagePickup, limit)
	// Rare and busy agents and projects need different plans, so no plan may be cached for all of them.
	args = append([]any{pgx.QueryExecModeCacheDescribe}, args...)
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, fmt.Sprintf(`
		SELECT e.id_event, e.created_at, e.from_phase, e.to_phase, e.actor_type, e.reason, e.id_user,
		       r.kind, r.id_project, coalesce(performed.id_user_agent, r.id_user_agent),
		       CASE WHEN e.to_phase IS DISTINCT FROM $%[4]d THEN performed.stage END,
		       i.id_issue_public, i.title, rel.id_release, rel.name
		FROM agent.run_event e
		JOIN agent.run r ON r.id_run = e.id_run
		LEFT JOIN issues.issue i ON i.id_issue = r.id_issue
		LEFT JOIN issues.release rel ON rel.id_release = r.id_release
		LEFT JOIN LATERAL (
			SELECT t.id_user_agent, t.stage
			FROM agent.task t
			WHERE t.id_run = e.id_run
			  AND CASE WHEN e.to_phase = $%[4]d THEN t.created_at >= e.created_at ELSE t.created_at <= e.created_at END
			ORDER BY CASE WHEN e.to_phase = $%[4]d THEN t.id_task ELSE -t.id_task END
			LIMIT 1
		) performed ON true
		WHERE %[1]s
		  AND r.kind <> ALL($%[2]d::text[])
		  AND e.reason IS DISTINCT FROM $%[3]d
		  AND (e.to_phase = $%[5]d AND e.actor_type = $%[6]d AND performed.stage = $%[7]d) IS NOT TRUE
		ORDER BY e.id_event DESC
		LIMIT $%[8]d
	`, condition, first, first+1, first+2, first+3, first+4, first+5, first+6), args...)
	if err != nil {
		return nil, fmt.Errorf("querying agent activity: %w", err)
	}
	events, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (*model.AgentActivityEvent, error) {
		event := &model.AgentActivityEvent{}
		err := row.Scan(&event.IdEvent, &event.CreatedAt, &event.FromPhase, &event.ToPhase, &event.ActorType, &event.Reason, &event.IdUser,
			&event.Kind, &event.IdProject, &event.IdUserAgent, &event.Stage,
			&event.IdIssuePublic, &event.IssueTitle, &event.IdRelease, &event.ReleaseName)
		return event, err
	})
	if err != nil {
		return nil, fmt.Errorf("reading agent activity: %w", err)
	}
	return events, nil
}
