package test

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
)

const (
	benchmarkFleetAgents  = 50
	benchmarkFleetRuns    = 5000
	benchmarkFleetViewers = 50
)

func seedFleetBenchmark(b *testing.B, app *issue.Application, token string, runs int) []int64 {
	b.Helper()
	idsProject := make([]int64, 10)
	for i := range idsProject {
		idsProject[i] = createProject(b, app, token, fmt.Sprintf("fleet-benchmark-%d", i))
	}
	exec := func(sql string, args ...any) {
		b.Helper()
		_, err := app.Pool.Exec(context.Background(), sql, args...)
		require.NoError(b, err)
	}
	var idsAgent []int64
	b.Cleanup(func() {
		exec("DELETE FROM agent.task WHERE id_user_agent = ANY($1)", idsAgent)
		exec("DELETE FROM projects.project WHERE id_project = ANY($1)", idsProject)
		exec("DELETE FROM users.user WHERE id_user = ANY($1)", idsAgent)
	})

	rows, err := app.Pool.Query(context.Background(), `
		INSERT INTO users.user (name, email, color_avatar_bg, is_agent, is_active)
		SELECT 'benchmark agent ' || n, 'fleet-benchmark-' || n || '@test.sk', '#123456', true, true
		FROM generate_series(1, $1::int) n
		RETURNING id_user
	`, benchmarkFleetAgents)
	require.NoError(b, err)
	idsAgent, err = pgx.CollectRows(rows, pgx.RowTo[int64])
	require.NoError(b, err)
	exec(`
		INSERT INTO projects.project_user (id_project, id_user, role)
		SELECT id_project, id_user, 'member' FROM unnest($1::bigint[]) id_project, unnest($2::bigint[]) id_user
	`, idsProject, idsAgent)

	// The first nine issues of an agent are its live work, the rest is history: a tenth
	// failed and is still open, a tenth failed and is closed, the others are done.
	exec(`
		WITH slot AS (
			SELECT n, ($2::bigint[])[n % cardinality($2::bigint[]) + 1] AS id_agent,
			       ($1::bigint[])[n / cardinality($2::bigint[]) % cardinality($1::bigint[]) + 1] AS id_project,
			       CASE
			           WHEN n / cardinality($2::bigint[]) >= 9 THEN CASE WHEN n % 10 < 2 THEN 'failed' ELSE 'done' END
			           ELSE (ARRAY['in_progress', 'awaiting_input', 'awaiting_approval', 'pr_open', 'pr_open', 'pr_open',
			                       'queued', 'queued', 'queued'])[n / cardinality($2::bigint[]) + 1]
			       END AS phase
			FROM generate_series(0, $3::int - 1) n
		), created AS (
			INSERT INTO issues.issue (id_issue_public, id_project, title, description, create_by, update_by, assigned_to, id_state)
			SELECT 0, s.id_project, 'benchmark ' || s.n, '', s.id_agent, s.id_agent, s.id_agent,
			       (SELECT id_state FROM issues.state
			        WHERE final = (s.phase = 'done' OR (s.phase = 'failed' AND s.n % 10 = 1)) ORDER BY id_state LIMIT 1)
			FROM slot s
			RETURNING id_issue, title
		)
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		SELECT c.id_issue, s.id_agent, s.id_project, s.phase, $4
		FROM slot s JOIN created c ON c.title = 'benchmark ' || s.n
	`, idsProject, idsAgent, runs, emptyStagePlan(b))
	exec(`
		INSERT INTO agent.task (id_run, id_user_agent, stage, attempt_no, status, started_at, finished_at, last_heartbeat_at)
		SELECT r.id_run, r.id_user_agent, 'design', n,
		       CASE WHEN n = 4 AND r.phase = 'in_progress' THEN 'active' ELSE 'completed' END,
		       now() - make_interval(mins => 60 - n * 10),
		       CASE WHEN n = 4 AND r.phase = 'in_progress' THEN NULL ELSE now() - make_interval(mins => 55 - n * 10) END,
		       now()
		FROM agent.run r CROSS JOIN generate_series(1, 4) n
		WHERE r.id_user_agent = ANY($1)
	`, idsAgent)
	exec(`
		INSERT INTO agent.run_event (id_run, from_phase, to_phase, actor_type, created_at)
		SELECT r.id_run, CASE WHEN n = 8 AND r.phase = 'failed' AND r.id_run % 5 = 0 THEN 'pr_open' ELSE 'in_progress' END,
		       CASE WHEN n = 8 THEN r.phase ELSE 'in_progress' END, 'system', now() + make_interval(mins => n)
		FROM agent.run r CROSS JOIN generate_series(1, 8) n
		WHERE r.id_user_agent = ANY($1)
	`, idsAgent)
	exec("ANALYZE")
	return idsProject
}

// seedFleetViewers creates benchmarkFleetViewers members of all the projects.
func seedFleetViewers(b *testing.B, app *issue.Application, idsProject []int64) []int64 {
	b.Helper()
	rows, err := app.Pool.Query(context.Background(), `
		INSERT INTO users.user (name, email, color_avatar_bg, is_active)
		SELECT 'benchmark viewer ' || n, 'fleet-viewer-' || n || '@test.sk', '#123456', true
		FROM generate_series(1, $1::int) n
		RETURNING id_user
	`, benchmarkFleetViewers)
	require.NoError(b, err)
	idsViewer, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	require.NoError(b, err)
	b.Cleanup(func() {
		_, err := app.Pool.Exec(context.Background(), "DELETE FROM users.user WHERE id_user = ANY($1)", idsViewer)
		require.NoError(b, err)
	})
	_, err = app.Pool.Exec(context.Background(), `
		INSERT INTO projects.project_user (id_project, id_user, role)
		SELECT id_project, id_user, 'member' FROM unnest($1::bigint[]) id_project, unnest($2::bigint[]) id_user
	`, idsProject, idsViewer)
	require.NoError(b, err)
	return idsViewer
}

func reportP95(b *testing.B, took []time.Duration) {
	b.Helper()
	slices.Sort(took)
	b.ReportMetric(float64(took[(len(took)-1)*95/100].Microseconds())/1000, "p95-ms")
}

// BenchmarkAgentFleet reports the p95 of GET /agent/fleet, which should stay below 300 ms.
func BenchmarkAgentFleet(b *testing.B) {
	app := Setup(b)
	token := Token(b, app)
	seedFleetBenchmark(b, app, token, benchmarkFleetRuns)

	var took []time.Duration
	for b.Loop() {
		start := time.Now()
		res := Request(b, app, "GET", fleetURL, "", token)
		took = append(took, time.Since(start))
		require.Equal(b, http.StatusOK, res.StatusCode)
	}
	reportP95(b, took)
}

// BenchmarkFleetNotifierTick reports the p95 of a tick that serves benchmarkFleetViewers users, which should
// stay below 250 ms.
func BenchmarkFleetNotifierTick(b *testing.B) {
	app := Setup(b)
	idsProject := seedFleetBenchmark(b, app, Token(b, app), benchmarkFleetRuns)
	idsViewer := seedFleetViewers(b, app, idsProject)
	recorder := &notifytest.Recorder{}
	recorder.Connect(idsViewer...)
	fleetNotifier := agent.NewFleetNotifier(injector.GetFleetReader(), injector.GetAclService(), recorder)
	require.NoError(b, fleetNotifier.TickOnce(context.Background()))
	require.Len(b, recorder.Drain(), benchmarkFleetViewers)

	var took []time.Duration
	for b.Loop() {
		start := time.Now()
		require.NoError(b, fleetNotifier.TickOnce(context.Background()))
		took = append(took, time.Since(start))
	}
	reportP95(b, took)
}
