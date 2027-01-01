package test

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/report"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
)

var relaxedLimits = report.Limits{Wait: 5 * time.Second, BlockTimeout: 5 * time.Second, Budget: 20 * time.Second, ProcessSlots: 2}

func (s *reportSeed) service(pool *pgxpool.Pool, limits report.Limits) *report.Service {
	return report.NewService(pool, repository.NewReportQueryRepository(pool), repository.NewReportRepository(pool, nil), injector.GetAgentConversationRepository(), injector.GetProjectRepository(), injector.GetAclService(), limits)
}

// lock makes every query over the table wait until the returned function is called.
func (s *reportSeed) lock(table string) (unlock func()) {
	s.t.Helper()
	tx, err := s.app.Pool.Begin(context.Background())
	require.NoError(s.t, err)
	_, err = tx.Exec(context.Background(), "LOCK TABLE "+table+" IN ACCESS EXCLUSIVE MODE")
	require.NoError(s.t, err)
	unlock = func() { _ = tx.Rollback(context.Background()) }
	s.t.Cleanup(unlock)
	return unlock
}

// waiting is the number of report queries held by a lock.
func (s *reportSeed) waiting() int {
	return int(s.insert(`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND wait_event_type = 'Lock' AND query LIKE 'WITH src%'`))
}

func (s *reportSeed) awaitWaiting(want int) {
	s.t.Helper()
	require.Eventually(s.t, func() bool { return s.waiting() == want }, 3*time.Second, 10*time.Millisecond)
}

func requireBusy(t *testing.T, err error) {
	t.Helper()
	var appErr *errs.Error
	require.True(t, errs.As(err, &appErr), "%v", err)
	require.Equal(t, "REPORT_BUSY", appErr.Code)
	require.Equal(t, http.StatusServiceUnavailable, appErr.HttpStatus())
}

func statuses(res *model.ReportQueryRes) []string {
	lines := []string{}
	for _, result := range res.Results {
		line := result.Status
		if result.Error != nil {
			line = result.Error.Code
		}
		lines = append(lines, line)
	}
	return lines
}

func TestReportLimits_SlowBlockFailsAlone(t *testing.T) {
	s := newReportSeed(t, "report-slow")
	s.issue(seedIssue{})
	limits := relaxedLimits
	limits.BlockTimeout = 200 * time.Millisecond
	byTag := group(`{"field":"tag"}`)
	body := reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", "") + "," + queryBlock("b", "issue", "count", byTag) + "," + queryBlock("c", "issue", "count", "")}.body()

	unlock := s.lock("issues.issue_tag")
	res, err := s.service(s.app.Pool, limits).Query(context.Background(), s.idAdmin, []byte(body))
	require.NoError(t, err)
	require.Equal(t, []string{"ok", "TIMEOUT", "ok"}, statuses(res))
	require.Empty(t, res.Results[1].Rows)
	require.Equal(t, []string{"=1"}, flat(res.Results[2]))

	unlock()
	res, err = s.service(s.app.Pool, limits).Query(context.Background(), s.idAdmin, []byte(body))
	require.NoError(t, err)
	require.Equal(t, []string{"ok", "ok", "ok"}, statuses(res))
}

func TestReportLimits_BlocksAfterTheBudgetDoNotRun(t *testing.T) {
	s := newReportSeed(t, "report-budget")
	limits := relaxedLimits
	limits.BlockTimeout, limits.Budget = 300*time.Millisecond, 400*time.Millisecond
	byTag := group(`{"field":"tag"}`)
	body := reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", byTag) + "," + queryBlock("b", "issue", "count", byTag) + "," + queryBlock("c", "issue", "count", "")}.body()

	s.lock("issues.issue_tag")
	started := time.Now()
	res, err := s.service(s.app.Pool, limits).Query(context.Background(), s.idAdmin, []byte(body))
	require.NoError(t, err)
	require.Equal(t, []string{"TIMEOUT", "BUDGET", "BUDGET"}, statuses(res))
	require.Less(t, time.Since(started), 2*time.Second)
}

func TestReportLimits_SlowNamesMeanBusy(t *testing.T) {
	s := newReportSeed(t, "report-slow-names")
	limits := relaxedLimits
	limits.BlockTimeout = 200 * time.Millisecond
	s.lock("issues.tag")
	body := reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", where(`"tags":["x"]`))}.body()
	_, err := s.service(s.app.Pool, limits).Query(context.Background(), s.idAdmin, []byte(body))
	requireBusy(t, err)
}

func TestReportLimits_Concurrency(t *testing.T) {
	s := newReportSeed(t, "report-concurrency")
	memberToken(t, s.app, s.token, s.idProject, "report-second@test.sk")
	memberToken(t, s.app, s.token, s.idProject, "report-third@test.sk")
	second, third := idOfUser(t, s.app, s.token, "report-second@test.sk"), idOfUser(t, s.app, s.token, "report-third@test.sk")
	limits := relaxedLimits
	limits.Wait = 200 * time.Millisecond
	reports := s.service(s.app.Pool, limits)
	slow := []byte(reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", group(`{"field":"tag"}`))}.body())
	fast := []byte(reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", "")}.body())

	unlock := s.lock("issues.issue_tag")
	done := make(chan error, 2)
	run := func(idUser int64) {
		_, err := reports.Query(context.Background(), idUser, slow)
		done <- err
	}
	go run(s.idAdmin)
	s.awaitWaiting(1)
	_, err := reports.Query(context.Background(), s.idAdmin, fast)
	requireBusy(t, err)
	_, err = reports.Query(context.Background(), second, fast)
	require.NoError(t, err, "another person still has a free slot")

	go run(second)
	s.awaitWaiting(2)
	_, err = reports.Query(context.Background(), third, fast)
	requireBusy(t, err)

	unlock()
	require.NoError(t, <-done)
	require.NoError(t, <-done)
	for _, idUser := range []int64{s.idAdmin, second, third} {
		_, err = reports.Query(context.Background(), idUser, fast)
		require.NoError(t, err)
	}
}

func TestReportLimits_WaitingForAConnection(t *testing.T) {
	s := newReportSeed(t, "report-pool")
	config := s.app.Pool.Config()
	config.MaxConns, config.MinConns = 1, 0
	pool, err := pgxpool.NewWithConfig(context.Background(), config)
	require.NoError(t, err)
	defer pool.Close()
	limits := relaxedLimits
	limits.Wait = 200 * time.Millisecond
	reports := s.service(pool, limits)
	body := []byte(reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", "")}.body())

	held, err := pool.Acquire(context.Background())
	require.NoError(t, err)
	_, err = reports.Query(context.Background(), s.idAdmin, body)
	requireBusy(t, err)
	held.Release()
	_, err = reports.Query(context.Background(), s.idAdmin, body)
	require.NoError(t, err)
}

func TestReportLimits_CancelledRequestStopsTheQuery(t *testing.T) {
	s := newReportSeed(t, "report-cancel")
	limits := relaxedLimits
	limits.BlockTimeout, limits.Budget = time.Minute, time.Minute
	reports := s.service(s.app.Pool, limits)
	slow := queryBlock("a", "issue", "count", group(`{"field":"tag"}`))
	body := []byte(reportRequest{project: s.idProject, blocks: slow}.body())

	s.lock("issues.issue_tag")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := reports.Query(ctx, s.idAdmin, body)
		done <- err
	}()
	s.awaitWaiting(1)
	cancel()
	select {
	case err := <-done:
		require.ErrorIs(t, err, context.Canceled)
	case <-time.After(3 * time.Second):
		t.Fatal("the request did not stop")
	}
	s.awaitWaiting(0)
	fast := []byte(reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", "")}.body())
	_, err := reports.Query(context.Background(), s.idAdmin, fast)
	require.NoError(t, err, "the slot is free again")
}

func TestReportLimits_BusyOverHttp(t *testing.T) {
	s := newReportSeed(t, "report-http-busy")
	limits := relaxedLimits
	limits.Wait = 100 * time.Millisecond
	injector.Set("report-service", s.service(s.app.Pool, limits))
	for _, key := range []string{"report-controller", "router", "http-server"} {
		injector.Clear(key)
	}
	app, err := issue.New()
	require.NoError(t, err)

	unlock := s.lock("issues.issue_tag")
	slow := reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", group(`{"field":"tag"}`))}.body()
	done := make(chan int, 1)
	go func() { done <- Request(t, app, "POST", "/api/private/report/query", slow, s.token).StatusCode }()
	s.awaitWaiting(1)
	res := Request(t, app, "POST", "/api/private/report/query", slow, s.token)
	require.Equal(t, http.StatusServiceUnavailable, res.StatusCode)
	require.Equal(t, "REPORT_BUSY", errorCode(t, res))
	unlock()
	require.Equal(t, http.StatusOK, <-done, fmt.Sprintf("project %d", s.idProject))
}
