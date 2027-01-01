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

// AgentRunChange tells what a committed write changed for the list of runs: the runs themselves, or
// what the runs are about.
type AgentRunChange struct {
	IdsRun     []int64
	IdsIssue   []int64
	IdsRelease []int64
	IdsReport  []int64
	IdsState   []int64
	Deleted    []DeletedAgentRun
	Lost       []LostAgentRuns
}

// DeletedAgentRun carries what tells who could see the run, as it can no longer be read.
type DeletedAgentRun struct {
	IdRun int64
	model.RunSubject
}

// LostAgentRuns are runs of a project that was deleted or that the users may no longer see.
type LostAgentRuns struct {
	IdProject int64
	// IdsUser saw the runs before the change. They may still see the project another way.
	IdsUser []int64
	IdsRun  []int64
}

func (c AgentRunChange) IsEmpty() bool {
	return len(c.IdsRun) == 0 && len(c.IdsIssue) == 0 && len(c.IdsRelease) == 0 && len(c.IdsReport) == 0 &&
		len(c.IdsState) == 0 && len(c.Deleted) == 0 && len(c.Lost) == 0
}

// AgentRunChangeListener learns about every committed write that changes a row of the list of runs. A
// repository method that writes such data must report it, or open lists keep the old row.
type AgentRunChangeListener interface {
	AgentRunsChanged(change AgentRunChange)
}

type agentRunChangeReporter struct {
	// listener is nil when nobody needs to know about the changes.
	listener AgentRunChangeListener
}

// agentRunsChanged tells the listener once the write is committed. Call it only after the write succeeded.
func (r agentRunChangeReporter) agentRunsChanged(ctx context.Context, change AgentRunChange) {
	if r.listener == nil || change.IsEmpty() {
		return
	}
	extctx.AfterCommit(ctx, func(context.Context) { r.listener.AgentRunsChanged(change) })
}

// collectDeletedAgentRuns expects the columns id_run, kind, id_project and the owner of a private run.
func collectDeletedAgentRuns(rows pgx.Rows) ([]DeletedAgentRun, error) {
	runs, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (DeletedAgentRun, error) {
		var run DeletedAgentRun
		err := row.Scan(&run.IdRun, &run.Kind, &run.IdProject, &run.IdOwner)
		return run, err
	})
	if err != nil {
		return nil, fmt.Errorf("collecting deleted runs: %w", err)
	}
	return runs, nil
}

// lostAgentRunsSelect reads the runs that the users of the CTE lost (id_project, id_user) saw in their projects.
// It leaves out private runs, whose kinds are $1, as these stay visible to their owner.
const lostAgentRunsSelect = `
	SELECT lost.id_project, array_agg(DISTINCT lost.id_user), runs.ids
	FROM lost
	JOIN (
		SELECT r.id_project, array_agg(r.id_run ORDER BY r.id_run) AS ids
		FROM agent.run r
		WHERE r.id_project IN (SELECT id_project FROM lost) AND r.kind <> ALL($1::text[])
		GROUP BY r.id_project
	) runs ON runs.id_project = lost.id_project
	GROUP BY lost.id_project, runs.ids`

// execLosingAgentRuns runs a write that returns LostAgentRuns and reports them. The arguments of the write start at $2.
func (r agentRunChangeReporter) execLosingAgentRuns(ctx context.Context, pool *pgxpool.Pool, query string, args ...any) error {
	rows, err := extctx.GetDb(ctx, pool).Query(ctx, query, append([]any{constants.PrivateRunKinds}, args...)...)
	if err != nil {
		return err
	}
	lost, err := pgx.CollectRows(rows, pgx.RowToStructByPos[LostAgentRuns])
	if err != nil {
		return err
	}
	r.agentRunsChanged(ctx, AgentRunChange{Lost: lost})
	return nil
}
