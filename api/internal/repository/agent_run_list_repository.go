package repository

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// The phases are literals, as Postgres uses the partial index of the active runs only for constants.
const (
	activePhases   = `('queued', 'in_progress', 'awaiting_input', 'awaiting_approval', 'pr_open')`
	finishedPhases = `('done', 'failed', 'cancelled')`
)

// runIsAnswered is a conversation that waits for its owner. It is listed as finished until the next message.
const runIsAnswered = `(r.phase = 'awaiting_input' AND r.kind IN ('chat', 'report'))`

// The times finished runs are ordered by are in milliseconds, the precision the client orders them by.
const (
	runFinishedAt = `date_trunc('milliseconds', coalesce(r.finished_at, r.created_at))`
	runAnsweredAt = `date_trunc('milliseconds', coalesce((
		SELECT max(answered.created_at) FROM agent.run_event answered
		WHERE answered.id_run = r.id_run AND answered.to_phase = 'awaiting_input'
	), r.created_at))`
	runListedAt = `CASE WHEN r.phase IN ` + finishedPhases + ` THEN ` + runFinishedAt + ` WHEN ` + runIsAnswered + ` THEN ` + runAnsweredAt + ` END`
)

type AgentRunListRepository struct {
	pool *pgxpool.Pool
}

func NewAgentRunListRepository(pool *pgxpool.Pool) *AgentRunListRepository {
	return &AgentRunListRepository{pool: pool}
}

// runQuery collects the conditions of a query over agent.run r and their arguments.
type runQuery struct {
	conditions []string
	args       []any
}

// add replaces $? with the number of the argument.
func (q *runQuery) add(condition string, value any) {
	q.args = append(q.args, value)
	q.conditions = append(q.conditions, strings.ReplaceAll(condition, "$?", fmt.Sprintf("$%d", len(q.args))))
}

// visibleRuns limits a query to the runs of the viewer's projects and the viewer's own private runs.
func visibleRuns(viewer model.RunViewer) *runQuery {
	return &runQuery{
		args: []any{viewer.IdsProject, viewer.IdUser, constants.PrivateRunKinds},
		conditions: []string{`(
			(r.kind <> ALL($3::text[]) AND r.id_project = ANY($1))
			OR (r.kind = ANY($3::text[]) AND r.id_run IN (SELECT own.id_run FROM agent.conversation own WHERE own.id_user = $2))
		)`},
	}
}

// LoadActiveRuns returns the unfinished runs of the viewer. The caller must order them by their state.
func (r *AgentRunListRepository) LoadActiveRuns(ctx context.Context, viewer model.RunViewer) ([]*model.AgentRunListRow, error) {
	query := visibleRuns(viewer)
	query.conditions = append(query.conditions, "r.phase IN "+activePhases, "NOT "+runIsAnswered)
	return r.loadRows(ctx, "SELECT r.id_run FROM agent.run r WHERE "+strings.Join(query.conditions, " AND "), "r.id_run DESC", query.args)
}

// LoadFinishedRuns returns at most limit runs of the viewer that match the filter, the last finished one first.
func (r *AgentRunListRepository) LoadFinishedRuns(ctx context.Context, viewer model.RunViewer, filter model.AgentRunListFilter, limit int) ([]*model.AgentRunListRow, error) {
	query := visibleRuns(viewer)
	if filter.IdUserAgent != nil {
		query.add("r.id_user_agent = $?", *filter.IdUserAgent)
	}
	if filter.IdProject != nil {
		query.add("r.id_project = $?", *filter.IdProject)
	}
	if filter.Kind != "" {
		query.add("r.kind = $?", filter.Kind)
	}
	isEnded := "r.phase IN " + finishedPhases
	if filter.State != "" && filter.State != constants.RunStateAnswered {
		query.args = append(query.args, filter.State)
		isEnded = fmt.Sprintf("r.phase = $%d", len(query.args))
	}
	after := ""
	if filter.After != nil {
		query.args = append(query.args, *filter.After.FinishedAt, filter.After.IdRun)
		after = fmt.Sprintf("WHERE (listed_at, id_run) < ($%d, $%d)", len(query.args)-1, len(query.args))
	}

	// Each kind of end is read on its own, so the many ended runs do not pay for the events of the answered ones.
	selects := []string{}
	addEnd := func(condition, at string) {
		selects = append(selects, fmt.Sprintf("SELECT r.id_run, %s AS listed_at FROM agent.run r WHERE %s",
			at, strings.Join(append(slices.Clone(query.conditions), condition), " AND ")))
	}
	if filter.State != constants.RunStateAnswered {
		addEnd(isEnded, runFinishedAt)
	}
	if filter.State == "" || filter.State == constants.RunStateAnswered {
		addEnd(runIsAnswered+" AND r.id_run IN (SELECT own.id_run FROM agent.conversation own WHERE own.id_user = $2)", runAnsweredAt)
	}
	return r.loadRows(ctx, fmt.Sprintf("SELECT id_run FROM (%s) ended %s ORDER BY listed_at DESC, id_run DESC LIMIT %d",
		strings.Join(selects, " UNION ALL "), after, limit), runListedAt+" DESC, r.id_run DESC", query.args)
}

// LoadChangedRuns returns the runs the change is about, of a changed state only the unfinished ones.
// The caller must filter them by what the viewer may see.
func (r *AgentRunListRepository) LoadChangedRuns(ctx context.Context, change AgentRunChange) ([]*model.AgentRunListRow, error) {
	args := []any{}
	selects := []string{}
	add := func(ids []int64, query string) {
		if len(ids) > 0 {
			args = append(args, ids)
			selects = append(selects, fmt.Sprintf(query, len(args)))
		}
	}
	add(change.IdsRun, "SELECT r.id_run FROM agent.run r WHERE r.id_run = ANY($%d)")
	add(change.IdsIssue, "SELECT r.id_run FROM agent.run r WHERE r.id_issue = ANY($%d)")
	add(change.IdsRelease, "SELECT r.id_run FROM agent.run r WHERE r.id_release = ANY($%d)")
	add(change.IdsReport, "SELECT conv.id_run FROM agent.conversation conv WHERE conv.id_report = ANY($%d)")
	add(change.IdsState, `SELECT r.id_run FROM agent.run r JOIN issues.issue i ON i.id_issue = r.id_issue
		WHERE i.id_state = ANY($%d) AND r.phase IN `+activePhases)
	if len(selects) == 0 {
		return nil, nil
	}
	return r.loadRows(ctx, strings.Join(selects, " UNION "), "r.id_run", args)
}

func (r *AgentRunListRepository) loadRows(ctx context.Context, idsQuery, order string, args []any) ([]*model.AgentRunListRow, error) {
	first := len(args) + 1
	args = append(slices.Clone(args), constants.TaskStatusActive, constants.StaleHeartbeatAge, constants.PhasePrOpen)
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, fmt.Sprintf(`
		WITH listed AS (%[1]s)
		SELECT r.id_run, coalesce(active.id_user_agent, r.id_user_agent), r.kind, r.id_project, r.phase, r.stage_plan,
		       active.id_task IS NOT NULL, coalesce(active.is_stale, false),
		       r.phase = 'failed' AND last_failure.from_phase IS NOT DISTINCT FROM $%[5]d,
		       r.id_issue IS NOT NULL, i.id_issue_public, i.title, i.assigned_to, coalesce(st.final, false),
		       rel.id_release, rel.name, conv.id_user, conv.id_conversation, conv.title,
		       conv.id_report, rep.name, rep.id_project, rep.create_by, coalesce(rep.is_shared, false),
		       r.created_at, `+runListedAt+`
		FROM listed
		JOIN agent.run r ON r.id_run = listed.id_run`+runSubjectJoins+`
		LEFT JOIN LATERAL (
			SELECT t.id_task, t.id_user_agent, coalesce(t.last_heartbeat_at, t.started_at) < now() - $%[4]d::interval AS is_stale
			FROM agent.task t
			WHERE t.id_run = r.id_run AND t.status = $%[3]d
			ORDER BY t.id_task
			LIMIT 1
		) active ON r.phase IN `+activePhases+`
		ORDER BY %[2]s
	`, idsQuery, order, first, first+1, first+2), args...)
	if err != nil {
		return nil, fmt.Errorf("querying listed runs: %w", err)
	}
	runs, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (*model.AgentRunListRow, error) {
		run := &model.AgentRunListRow{}
		err := row.Scan(&run.IdRun, &run.IdUserAgent, &run.Kind, &run.IdProject, &run.Phase, &run.StagePlan,
			&run.IsExecuting, &run.IsStale, &run.IsPrClosed,
			&run.HasIssue, &run.IdIssuePublic, &run.IssueTitle, &run.IdAssignee, &run.IsIssueFinal,
			&run.IdRelease, &run.ReleaseName, &run.IdOwner, &run.IdConversation, &run.ConversationTitle,
			&run.IdReport, &run.ReportName, &run.IdReportProject, &run.IdReportCreator, &run.IsReportShared,
			&run.CreatedAt, &run.FinishedAt)
		return run, err
	})
	if err != nil {
		return nil, fmt.Errorf("reading listed runs: %w", err)
	}
	return runs, nil
}

// LoadApprovals returns the times a person approved a stage of the runs by run.
func (r *AgentRunListRepository) LoadApprovals(ctx context.Context, idsRun []int64) (map[int64][]time.Time, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT id_run, created_at
		FROM agent.run_event
		WHERE id_run = ANY($1) AND actor_type = $2 AND reason = $3
	`, idsRun, constants.ActorTypeUser, constants.RunEventApproved)
	if err != nil {
		return nil, fmt.Errorf("querying run approvals: %w", err)
	}
	approvals := map[int64][]time.Time{}
	var idRun int64
	var approvedAt time.Time
	_, err = pgx.ForEachRow(rows, []any{&idRun, &approvedAt}, func() error {
		approvals[idRun] = append(approvals[idRun], approvedAt)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("reading run approvals: %w", err)
	}
	return approvals, nil
}
