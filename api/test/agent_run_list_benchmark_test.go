package test

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
)

const benchmarkListedRuns = 50_000

// BenchmarkRunList reports the p95 of GET /agent/runs, which should stay below 300 ms with any filter.
func BenchmarkRunList(b *testing.B) {
	app := Setup(b)
	token := Token(b, app)
	idsProject := seedFleetBenchmark(b, app, token, benchmarkListedRuns)
	var idAgent int64
	require.NoError(b, app.Pool.QueryRow(context.Background(),
		"SELECT id_user_agent FROM agent.run WHERE id_project = $1 LIMIT 1", idsProject[0]).Scan(&idAgent))

	for _, view := range []struct{ name, state string }{{"active", "waiting"}, {"finished", "failed"}} {
		for _, filter := range []struct{ name, query string }{
			{"all", ""},
			{"agent", fmt.Sprintf("&idUserAgent=%d", idAgent)},
			{"project", fmt.Sprintf("&idProject=%d", idsProject[0])},
			{"state", "&state=" + view.state},
			{"kind", "&kind=issue"},
			{"empty", "&kind=release_notes"},
		} {
			b.Run(view.name+"/"+filter.name, func(b *testing.B) {
				var took []time.Duration
				for b.Loop() {
					start := time.Now()
					res := Request(b, app, "GET", runListURL+"?view="+view.name+filter.query, "", token)
					took = append(took, time.Since(start))
					require.Equal(b, http.StatusOK, res.StatusCode)
				}
				reportP95(b, took)
			})
		}
	}
}

// BenchmarkRunListNotifier reports the p95 of sending 100 changed runs to benchmarkFleetViewers users, which
// should stay below 100 ms.
func BenchmarkRunListNotifier(b *testing.B) {
	app := Setup(b)
	idsProject := seedFleetBenchmark(b, app, Token(b, app), benchmarkListedRuns)
	recorder := &notifytest.Recorder{}
	recorder.Connect(seedFleetViewers(b, app, idsProject)...)
	rows, err := app.Pool.Query(context.Background(),
		"SELECT id_run FROM agent.run WHERE id_project = ANY($1) ORDER BY id_run LIMIT 100", idsProject)
	require.NoError(b, err)
	idsRun, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	require.NoError(b, err)
	notifier := agent.NewRunListNotifier(injector.GetRunListReader(), injector.GetAclService(), recorder)

	var took []time.Duration
	for b.Loop() {
		notifier.AgentRunsChanged(repository.AgentRunChange{IdsRun: idsRun})
		start := time.Now()
		require.NoError(b, notifier.SendChanges(context.Background()))
		took = append(took, time.Since(start))
		require.Len(b, recorder.Drain(), benchmarkFleetViewers)
	}
	reportP95(b, took)
}
