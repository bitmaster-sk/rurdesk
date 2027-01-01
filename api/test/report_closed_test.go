package test

import (
	"fmt"
	"testing"

	"github.com/stretchr/testify/require"
)

const closedByWeek = `{"field":"closedAt","bucket":"week"}`

func TestReportClosed_CountsTasksByTheTimeTheyWereClosed(t *testing.T) {
	s := newReportSeed(t, "report-closed")
	open, done := s.state(s.idProject, "Doing", false), s.state(s.idProject, "Done", true)
	s.issue(seedIssue{title: "first week", idState: done, closedAt: "2026-03-04 12:00"})
	s.issue(seedIssue{title: "third week", idState: done, closedAt: "2026-03-18 12:00"})
	s.issue(seedIssue{title: "end of the third week", idState: done, closedAt: "2026-03-22 23:59:59"})
	s.issue(seedIssue{title: "closed without a time", idState: done})
	s.issue(seedIssue{title: "open", idState: open})
	s.issue(seedIssue{title: "no longer final", idState: open, closedAt: "2026-03-04 12:00"})
	s.issue(seedIssue{title: "state was deleted", closedAt: "2026-03-04 12:00"})

	march := where(`"closedAt":{"from":"2026-03-02","to":"2026-03-22"}`)
	byWeek := queryBlock("a", "issue", "count", group(closedByWeek)+march)
	require.Equal(t, []string{"2026-03-02=1", "2026-03-09=0", "2026-03-16=2"}, flat(s.one(reportRequest{blocks: byWeek})))
	require.Equal(t, 3.0, s.number("issue", "count", march))

	withoutPeriod := flat(s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(closedByWeek))}))
	require.Equal(t, "2026-03-02=1", withoutPeriod[0], "the axis begins with the first closed task")
	for _, line := range withoutPeriod {
		require.NotContains(t, line, "(none)", "a task without a time makes no group")
	}

	s.exec(`UPDATE issues.state SET final = true WHERE id_state = $1`, open)
	require.Equal(t, []string{"2026-03-02=2", "2026-03-09=0", "2026-03-16=2"}, flat(s.one(reportRequest{blocks: byWeek})),
		"the time counts again once the state is final")
}

func TestReportClosed_FilterAndTrackedTime(t *testing.T) {
	s := newReportSeed(t, "report-closed-filter")
	done := s.state(s.idProject, "Done", true)
	march := s.issue(seedIssue{idState: done, createdAt: "2026-01-05 12:00", closedAt: "2026-03-04 12:00"})
	april := s.issue(seedIssue{idState: done, createdAt: "2026-03-05 12:00", closedAt: "2026-04-04 12:00"})
	s.track(march, s.idAdmin, 600, "2026-02-01 08:00")
	s.track(april, s.idAdmin, 60, "2026-03-10 08:00")

	filters := `[{"id":"period","control":"dateRange","targets":{"issue":"createdAt","track":"closedAt"},"default":{"from":"2026-03-01","to":"2026-03-31"}}]`
	retargeted := `{"id":"b","type":"number","w":3,"filters":{"period":"closedAt"},"query":{"entity":"issue","measure":{"op":"count"},"where":{"createdAt":{"to":"2026-02-28"}}}}`
	res := s.query(reportRequest{filters: filters, blocks: retargeted + "," + queryBlock("t", "track", "sum tracked", "")})
	require.Equal(t, []string{"=1"}, flat(res.Results[0]))
	require.Equal(t, []string{"=600"}, flat(res.Results[1]), "time of the tasks closed in the period")
	require.Equal(t, 60.0, s.number("track", "sum tracked", where(`"closedAt":{"from":"2026-04-01"}`)))
}

func TestReportClosed_IsOnlyTheFirstGroup(t *testing.T) {
	s := newReportSeed(t, "report-closed-second")
	body := reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", group(`{"field":"state"},`+closedByWeek))}.body()
	status, raw := postReport(t, s.app, s.token, body)
	require.Equal(t, 400, status, raw)
	require.Contains(t, raw, "blocks[0].query.groupBy[1].field: a time field can only be the first")
}

func TestReportDuration_LeadAndCycleTime(t *testing.T) {
	s := newReportSeed(t, "report-duration")
	done := s.state(s.idProject, "Done", true)
	closed := func(created, started, closedAt string) {
		s.issue(seedIssue{idState: done, createdAt: created, startedAt: started, closedAt: closedAt})
	}
	closed("2026-03-02 00:00", "2026-03-02 12:00", "2026-03-03 00:00")
	closed("2026-03-02 00:00", "2026-03-03 00:00", "2026-03-04 00:00")
	closed("2026-03-02 00:00", "", "2026-03-06 00:00")
	require.Nil(t, s.one(reportRequest{blocks: queryBlock("n", "issue", "median cycleTime", where(`"closedAt":{"from":"2026-04-01"}`))}).Rows[0].Value,
		"a number without data is empty")

	const day = 86400.0
	require.Equal(t, 2*day, s.number("issue", "median leadTime", ""), "the middle of three")
	require.InDelta(t, 7.0/3*day, s.number("issue", "avg leadTime", ""), 1e-6)
	require.InDelta(t, 3.4*day, s.number("issue", "p85 leadTime", ""), 1e-6)
	require.Equal(t, 0.75*day, s.number("issue", "median cycleTime", ""), "between the two, without the task nobody started")
	require.Equal(t, 0.75*day, s.number("issue", "avg cycleTime", ""))

	s.issue(seedIssue{createdAt: "2026-03-02 00:00", startedAt: "2026-03-02 00:00", closedAt: "2026-06-02 00:00"})
	require.Equal(t, 2*day, s.number("issue", "median leadTime", ""), "only tasks in a final state")

	closed("2026-03-16 00:00", "2026-03-16 00:00", "2026-03-17 00:00")
	byWeek := group(closedByWeek) + where(`"closedAt":{"from":"2026-03-02","to":"2026-03-22"}`)
	for _, op := range []string{"avg", "median", "p85"} {
		rows := flat(s.one(reportRequest{blocks: queryBlock("a", "issue", op+" leadTime", byWeek)}))
		require.Equal(t, []string{"2026-03-09=-", "2026-03-16=86400"}, rows[1:], op)
	}
}

func TestReportDuration_GroupsOverTheLimitAreLeftOut(t *testing.T) {
	s := newReportSeed(t, "report-duration-limit")
	done := s.state(s.idProject, "Done", true)
	for i, name := range []string{"Jan", "Eva", "Ivo"} {
		s.issue(seedIssue{idState: done, idAssignee: s.user(name), createdAt: "2026-03-01 00:00", startedAt: "2026-03-01 00:00",
			closedAt: fmt.Sprintf("2026-03-0%d 00:00", i+2)})
	}
	for _, measure := range []string{"median leadTime", "p85 cycleTime"} {
		result := s.one(reportRequest{blocks: queryBlock("a", "issue", measure, group(`{"field":"assignee"}`)+`,"limit":2`)})
		require.Equal(t, []string{"Ivo=259200", "Eva=172800"}, flat(result))
		require.False(t, result.HasOther)
		require.True(t, result.IsTruncated)
	}
}

func (s *reportSeed) coverage(entity, measure, rest string) string {
	s.t.Helper()
	coverage := s.one(reportRequest{blocks: queryBlock("c", entity, measure, rest)}).Coverage
	if coverage == nil {
		return "none"
	}
	return fmt.Sprintf("%d of %d", coverage.Counted, coverage.Total)
}

func TestReportCoverage_CountsClosedTasksOfTheBlock(t *testing.T) {
	s := newReportSeed(t, "report-coverage")
	open, done := s.state(s.idProject, "Doing", false), s.state(s.idProject, "Done", true)
	severe := s.severity(s.idProject, "Severe", "#000000")
	started := s.issue(seedIssue{idState: done, createdAt: "2026-01-01", startedAt: "2026-02-01", closedAt: "2026-02-10"})
	s.issue(seedIssue{idState: done, createdAt: "2026-02-20", closedAt: "2026-02-20"})
	s.issue(seedIssue{idState: done, createdAt: "2026-01-01", startedAt: "2026-02-01", closedAt: "2026-03-10"})
	untimed := s.issue(seedIssue{idState: done, idSeverity: severe, createdAt: "2026-01-05", updatedAt: "2026-02-20"})
	s.issue(seedIssue{idState: done, createdAt: "2026-03-05", updatedAt: "2026-03-20"})
	s.issue(seedIssue{idState: open, closedAt: "2026-03-10"})

	closedAt := func(period string) string { return where(`"closedAt":` + period) }
	require.Equal(t, "3 of 5", s.coverage("issue", "median leadTime", ""))
	require.Equal(t, "2 of 5", s.coverage("issue", "median cycleTime", ""), "a task nobody started has no cycle time")
	require.Equal(t, "3 of 5", s.coverage("issue", "count", group(closedByWeek)))
	require.Equal(t, "0 of 1", s.coverage("issue", "median leadTime", where(`"severities":["Severe"]`)))

	// A task without a time was closed between its creation and its last change.
	require.Equal(t, "2 of 4", s.coverage("issue", "count", closedAt(`{"from":"2026-02-15"}`)))
	require.Equal(t, "1 of 4", s.coverage("issue", "median cycleTime", closedAt(`{"from":"2026-02-15"}`)))
	require.Equal(t, "1 of 2", s.coverage("issue", "count", closedAt(`{"from":"2026-03-02"}`)), "one did not change in the period")
	require.Equal(t, "2 of 3", s.coverage("issue", "count", closedAt(`{"to":"2026-02-28"}`)), "one did not exist in the period")
	require.Equal(t, "0 of 0", s.coverage("issue", "count", closedAt(`{"from":"2026-03-25"}`)))
	require.Equal(t, "0 of 1", s.coverage("issue", "count", group(closedByWeek)+closedAt(`{"from":"2026-01-10","to":"2026-01-20"}`)),
		"an axis without data still tells it")

	s.track(started, s.idAdmin, 60, "2026-02-02 08:00")
	s.track(started, s.idAdmin, 60, "2026-02-03 08:00")
	s.track(untimed, s.idAdmin, 60, "2026-02-03 08:00")
	require.Equal(t, "1 of 2", s.coverage("track", "sum tracked", closedAt(`{"to":"2026-12-31"}`)), "a task counts once")
	require.Equal(t, "1 of 1", s.coverage("track", "sum tracked", where(`"closedAt":{"to":"2026-12-31"},"startAt":{"to":"2026-02-02"}`)))

	require.Equal(t, "none", s.coverage("issue", "count", group(`{"field":"createdAt","bucket":"week"}`)))
	require.Equal(t, "none", s.coverage("track", "sum tracked", ""))
	failed := s.query(reportRequest{blocks: queryBlock("a", "issue", "count", group(`{"field":"closedAt","bucket":"day"}`)+closedAt(`{"from":"2020-01-01"}`))})
	require.Equal(t, "error", failed.Results[0].Status)
	require.Nil(t, failed.Results[0].Coverage)
}
