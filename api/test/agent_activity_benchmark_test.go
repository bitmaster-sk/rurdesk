package test

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
)

const (
	benchmarkActivityRuns     = 50_000
	benchmarkActivityProjects = 20
	benchmarkActivityAgents   = 50
)

type activityBenchmark struct {
	idAgentBusy      int64
	idAgentCommon    int64
	idAgentRare      int64
	tokenRareProject string
}

// seedActivityBenchmark logs eight events for every run. The last project and the last agent have only
// the 20 oldest runs, the first agent has half of all runs.
func seedActivityBenchmark(b *testing.B, app *issue.Application, token string) activityBenchmark {
	b.Helper()
	ctx := context.Background()
	exec := func(sql string, args ...any) {
		b.Helper()
		_, err := app.Pool.Exec(ctx, sql, args...)
		require.NoError(b, err)
	}
	idsProject := make([]int64, benchmarkActivityProjects)
	for i := range idsProject {
		idsProject[i] = createProject(b, app, token, fmt.Sprintf("activity-benchmark-%d", i))
	}
	var idsAgent []int64
	b.Cleanup(func() {
		exec("DELETE FROM agent.task WHERE id_user_agent = ANY($1)", idsAgent)
		exec("DELETE FROM projects.project WHERE id_project = ANY($1)", idsProject)
		exec("DELETE FROM users.user WHERE id_user = ANY($1) OR email = 'activity-benchmark@test.sk'", idsAgent)
	})
	rows, err := app.Pool.Query(ctx, `
		INSERT INTO users.user (name, email, color_avatar_bg, is_agent, is_active)
		SELECT 'benchmark agent ' || n, 'activity-benchmark-' || n || '@test.sk', '#123456', true, true
		FROM generate_series(1, $1::int) n
		RETURNING id_user
	`, benchmarkActivityAgents)
	require.NoError(b, err)
	idsAgent, err = pgx.CollectRows(rows, pgx.RowTo[int64])
	require.NoError(b, err)

	exec(`
		WITH slot AS (
			SELECT n,
			       ($1::bigint[])[CASE WHEN n <= 20 THEN cardinality($1::bigint[]) ELSE n % (cardinality($1::bigint[]) - 1) + 1 END] AS id_project,
			       ($2::bigint[])[CASE WHEN n <= 20 THEN cardinality($2::bigint[]) WHEN n % 2 = 0 THEN 1
			                          ELSE n % (cardinality($2::bigint[]) - 1) + 1 END] AS id_agent
			FROM generate_series(1, $3::int) n
		), created AS (
			INSERT INTO issues.issue (id_issue_public, id_project, title, description, create_by, update_by, assigned_to, id_state)
			SELECT 0, id_project, 'benchmark ' || n, '', id_agent, id_agent, id_agent,
			       (SELECT id_state FROM issues.state WHERE final ORDER BY id_state LIMIT 1)
			FROM slot
			RETURNING id_issue, title
		)
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		SELECT c.id_issue, s.id_agent, s.id_project, 'done', $4
		FROM slot s JOIN created c ON c.title = 'benchmark ' || s.n
		ORDER BY s.n
	`, idsProject, idsAgent, benchmarkActivityRuns, emptyStagePlan(b))
	exec(`
		INSERT INTO agent.task (id_run, id_user_agent, stage, attempt_no, status, created_at)
		SELECT r.id_run, r.id_user_agent, (ARRAY['pickup', 'brainstorming', 'design', 'implementation'])[n], 1, 'completed',
		       now() - interval '400 days' + r.id_run * interval '1 minute' + n * interval '10 seconds'
		FROM agent.run r CROSS JOIN generate_series(1, 4) n
		WHERE r.id_user_agent = ANY($1)
		ORDER BY r.id_run, n
	`, idsAgent)
	exec(`
		INSERT INTO agent.run_event (id_run, from_phase, to_phase, actor_type, reason, created_at)
		SELECT r.id_run, 'in_progress', CASE WHEN n = 8 THEN 'done' ELSE 'in_progress' END, 'agent', 'complete_stage:output_submitted',
		       now() - interval '400 days' + r.id_run * interval '1 minute' + n * interval '5 seconds' + interval '6 seconds'
		FROM agent.run r CROSS JOIN generate_series(1, 8) n
		WHERE r.id_user_agent = ANY($1)
		ORDER BY r.id_run, n
	`, idsAgent)
	exec("ANALYZE")

	seeded := activityBenchmark{idAgentBusy: idsAgent[0], idAgentCommon: idsAgent[1], idAgentRare: idsAgent[len(idsAgent)-1]}
	seeded.tokenRareProject = createUserAsAdmin(b, app, token,
		`{"name":"activity benchmark","email":"activity-benchmark@test.sk","password":"kreslo"}`)
	member, err := injector.GetUserRepository().LoadUserByEmail(ctx, "activity-benchmark@test.sk")
	require.NoError(b, err)
	exec("INSERT INTO projects.project_user (id_project, id_user, role) VALUES ($1, $2, 'member')",
		idsProject[len(idsProject)-1], member.IdUser)
	return seeded
}

// BenchmarkAgentActivity reports the p95 of a page of GET /agent/activity, which should stay below 300 ms.
func BenchmarkAgentActivity(b *testing.B) {
	app := Setup(b)
	token := Token(b, app)
	seeded := seedActivityBenchmark(b, app, token)
	// The cases share the plans the database caches, so rare cases come before and after the common ones.
	cases := []struct{ name, token, query string }{
		{"rare project", seeded.tokenRareProject, ""},
		{"all projects", token, ""},
		{"rare agent", token, fmt.Sprintf("?idUserAgent=%d", seeded.idAgentRare)},
		{"busy agent", token, fmt.Sprintf("?idUserAgent=%d", seeded.idAgentBusy)},
		{"common agent", token, fmt.Sprintf("?idUserAgent=%d", seeded.idAgentCommon)},
		{"rare agent of a rare project", seeded.tokenRareProject, fmt.Sprintf("?idUserAgent=%d", seeded.idAgentRare)},
		{"foreign agent", seeded.tokenRareProject, fmt.Sprintf("?idUserAgent=%d", seeded.idAgentCommon)},
		{"rare project again", seeded.tokenRareProject, ""},
		{"rare agent again", token, fmt.Sprintf("?idUserAgent=%d", seeded.idAgentRare)},
	}
	for _, bc := range cases {
		b.Run(bc.name, func(b *testing.B) {
			var took []time.Duration
			for b.Loop() {
				start := time.Now()
				res := Request(b, app, "GET", activityURL+bc.query, "", bc.token)
				took = append(took, time.Since(start))
				require.Equal(b, http.StatusOK, res.StatusCode)
			}
			reportP95(b, took)
		})
	}
}
