package test

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

func TestReportTime_DaysBelongToTheReaderZone(t *testing.T) {
	s := newReportSeed(t, "report-zone")
	s.issue(seedIssue{createdAt: "2026-03-10 23:30"})
	s.issue(seedIssue{createdAt: "2026-03-10 22:59:59.999999"})
	byDay := group(`{"field":"createdAt","bucket":"day"}`)
	one := func(tz, period string) *model.ReportResult {
		return s.one(reportRequest{tz: tz, blocks: queryBlock("a", "issue", "count", byDay+where(`"createdAt":`+period))})
	}
	march := `{"from":"2026-03-10","to":"2026-03-11"}`
	require.Equal(t, []string{"2026-03-10=2", "2026-03-11=0"}, flat(one("UTC", march)))
	result := one("Europe/Bratislava", march)
	require.Equal(t, []string{"2026-03-10=1", "2026-03-11=1"}, flat(result))
	key := result.Rows[1].Keys[0]
	require.Equal(t, "2026-03-10T23:00:00Z", key.From.Format(time.RFC3339))
	require.Equal(t, "2026-03-11T23:00:00Z", key.To.Format(time.RFC3339))
	require.Equal(t, "day", result.Columns[0].Bucket)

	require.Equal(t, []string{"2026-03-10=2"}, flat(one("UTC", `{"from":"2026-03-10","to":"2026-03-10"}`)), "the last day is included whole")
	require.Equal(t, []string{"2026-03-10=1"}, flat(one("Europe/Bratislava", `{"from":"2026-03-10","to":"2026-03-10"}`)))
	for _, tz := range []string{"Asia/Calcutta", "Europe/Kiev"} {
		require.Len(t, one(tz, march).Rows, 2, tz)
	}
}

func TestReportTime_ClockChangeAtMidnight(t *testing.T) {
	s := newReportSeed(t, "report-santiago")
	s.issue(seedIssue{createdAt: "2026-09-06 03:59:59"})
	s.issue(seedIssue{createdAt: "2026-09-06 04:00:00"})
	result := s.one(reportRequest{tz: "America/Santiago", blocks: queryBlock("a", "issue", "count",
		group(`{"field":"createdAt","bucket":"day"}`)+where(`"createdAt":{"from":"2026-09-05","to":"2026-09-06"}`))})
	require.Equal(t, []string{"2026-09-05=1", "2026-09-06=1"}, flat(result))
}

func TestReportTime_InvalidZone(t *testing.T) {
	s := newReportSeed(t, "report-badzone")
	for _, tz := range []string{"Mars/Base", "FOO5", "Local"} {
		body := reportRequest{project: s.idProject, tz: tz, blocks: queryBlock("a", "issue", "count", "")}.body()
		res := Request(t, s.app, "POST", "/api/private/report/query", body, s.token)
		require.Equal(t, http.StatusBadRequest, res.StatusCode, tz)
		require.Equal(t, "REPORT_TIMEZONE_INVALID", errorCode(t, res), tz)
	}
	body := fmt.Sprintf(`{"idProject":%d,"tz":"","definition":{"v":1,"filters":[],"blocks":[]}}`, s.idProject)
	res := Request(t, s.app, "POST", "/api/private/report/query", body, s.token)
	require.Equal(t, http.StatusBadRequest, res.StatusCode)
	require.Equal(t, "REPORT_TIMEZONE_INVALID", errorCode(t, res))
}

func TestReportAxis_EmptyBucketsAreFilledInEverySeries(t *testing.T) {
	s := newReportSeed(t, "report-axis")
	jan := s.user("Jan")
	s.issue(seedIssue{createdAt: "2026-03-04 12:00", idAssignee: jan, tracked: 60})
	s.issue(seedIssue{createdAt: "2026-03-18 12:00", tracked: 120})
	s.issue(seedIssue{createdAt: "2026-03-18 13:00", idAssignee: jan, tracked: 60})
	period := where(`"createdAt":{"from":"2026-03-04","to":"2026-03-20"}`)
	axis := `{"field":"createdAt","bucket":"week"}`

	require.Equal(t, []string{"2026-03-02=1", "2026-03-09=0", "2026-03-16=2"},
		flat(s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(axis)+period)})))
	require.Equal(t, []string{"2026-03-02=60", "2026-03-09=-", "2026-03-16=90"},
		flat(s.one(reportRequest{blocks: queryBlock("a", "issue", "avg tracked", group(axis)+period)})))
	require.Equal(t, []string{
		"2026-03-02/Jan=1", "2026-03-02/(none)=0", "2026-03-09/Jan=0", "2026-03-09/(none)=0", "2026-03-16/Jan=1", "2026-03-16/(none)=1",
	}, flat(s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(axis+`,{"field":"assignee"}`)+period+`,"limit":1`)})),
		"limit does not cut the axis")
	require.Equal(t, []string{"2026-03-01=3"},
		flat(s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(`{"field":"createdAt","bucket":"month"}`)+where(`"createdAt":{"to":"2026-03-31"}`))})),
		"without a start the axis begins with the first value")
	require.Empty(t, s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(axis)+where(`"createdAt":{"from":"2025-01-01","to":"2025-02-01"}`))}).Rows)
	require.Empty(t, s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(axis)+where(`"createdAt":{"within":"24h"}`))}).Rows)
}

func TestReportAxis_TooManyBucketsFailsOnlyTheBlock(t *testing.T) {
	s := newReportSeed(t, "report-buckets")
	s.issue(seedIssue{createdAt: "2024-01-01 12:00"})
	res := s.query(reportRequest{blocks: queryBlock("a", "issue", "count", group(`{"field":"createdAt","bucket":"day"}`)) + "," +
		queryBlock("b", "issue", "count", group(`{"field":"createdAt","bucket":"month"}`))})
	require.Equal(t, "error", res.Results[0].Status)
	require.Equal(t, "TOO_MANY_BUCKETS", res.Results[0].Error.Code)
	require.NotEmpty(t, res.Results[0].Error.Message)
	require.Empty(t, res.Results[0].Rows)
	require.Equal(t, "ok", res.Results[1].Status)
	require.Greater(t, len(res.Results[1].Rows), 24)
}

func TestReportAxis_OpenEndReachesTodayOrTheLastValue(t *testing.T) {
	s := newReportSeed(t, "report-open-end")
	today := time.Now().UTC().Truncate(24 * time.Hour)
	idIssue := s.issue(seedIssue{})
	s.track(idIssue, s.idAdmin, 60, today.AddDate(0, 0, -2).Format(time.DateTime))
	block := queryBlock("a", "track", "count", group(`{"field":"startAt","bucket":"day"}`)+where(`"startAt":{"within":"72h"}`))

	rows := s.one(reportRequest{blocks: block}).Rows
	require.Equal(t, today.Format(time.DateOnly), rows[len(rows)-1].Keys[0].Label)
	require.Equal(t, today.AddDate(0, 0, -3).Format(time.DateOnly), rows[0].Keys[0].Label)

	s.track(idIssue, s.idAdmin, 60, today.AddDate(0, 0, 2).Format(time.DateTime))
	rows = s.one(reportRequest{blocks: block}).Rows
	require.Equal(t, today.AddDate(0, 0, 2).Format(time.DateOnly), rows[len(rows)-1].Keys[0].Label)
	require.Equal(t, 1.0, *rows[len(rows)-1].Value)
}

func TestReportTrack_GroupsAndConditions(t *testing.T) {
	s := newReportSeed(t, "report-track")
	jan, eva := s.user("Jan"), s.user("Eva")
	grave := s.severity(s.idProject, "Grave", "#000000")
	first := s.issue(seedIssue{title: "first", idSeverity: grave})
	second := s.issue(seedIssue{title: "second"})
	s.track(first, jan, 3600, "2026-03-03 08:00")
	s.track(first, eva, 1800, "2026-03-10 08:00")
	s.track(second, jan, 600, "2026-03-11 08:00")
	s.track(second, jan, 60, "")

	axis := `{"field":"startAt","bucket":"week"}`
	until := where(`"startAt":{"to":"2026-03-15"}`)
	require.Equal(t, []string{"2026-03-02/Jan=3600", "2026-03-02/Eva=0", "2026-03-09/Jan=600", "2026-03-09/Eva=1800"},
		flat(s.one(reportRequest{blocks: queryBlock("a", "track", "sum tracked", group(axis+`,{"field":"user"}`)+until)})))
	require.Equal(t, 5400.0, s.number("track", "sum tracked", where(`"severities":["Grave"]`)))
	require.Equal(t, 1800.0, s.number("track", "sum tracked", where(fmt.Sprintf(`"users":[%d]`, eva))))

	lines := flat(s.one(reportRequest{blocks: queryBlock("a", "track", "sum tracked", group(axis))}))
	require.Equal(t, "(none)=60", lines[len(lines)-1], "an entry without a time is a group of its own")

	result := s.one(reportRequest{blocks: queryBlock("a", "track", "sum tracked", group(`{"field":"issue"}`))})
	require.Equal(t, []string{"first=5400", "second=660"}, flat(result))
	key := result.Rows[0].Keys[0]
	require.Equal(t, []int64{first}, key.Ids)
	require.Equal(t, s.idProject, *key.IdProject)
	require.Equal(t, int64(1), *key.IdIssuePublic)
	require.Equal(t, 6060.0, s.number("track", "sum tracked", ""))
}

func TestReportTrack_OnlyEntriesWithoutATime(t *testing.T) {
	s := newReportSeed(t, "report-notime")
	s.track(s.issue(seedIssue{}), s.idAdmin, 60, "")
	require.Equal(t, []string{"(none)=60"},
		flat(s.one(reportRequest{blocks: queryBlock("a", "track", "sum tracked", group(`{"field":"startAt","bucket":"day"}`))})))
}
