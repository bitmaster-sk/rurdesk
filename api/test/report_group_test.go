package test

import (
	"fmt"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

func group(fields string) string { return `,"groupBy":[` + fields + `]` }

func TestReportGroup_RestIsMergedIntoOther(t *testing.T) {
	s := newReportSeed(t, "report-other")
	for i := range 30 {
		severity := s.severity(s.idProject, fmt.Sprintf("s%02d", i), "#000000")
		for range 30 - i {
			s.issue(seedIssue{idSeverity: severity, estimated: int64(i+1) * 60})
		}
	}
	s.issue(seedIssue{})

	result := s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(`{"field":"severity"}`))})
	lines := flat(result)
	require.Len(t, lines, 22)
	require.Equal(t, "s00=30", lines[0])
	require.Equal(t, "s19=11", lines[19])
	require.Equal(t, []string{"(other)=55", "(none)=1"}, lines[20:], "tasks without the value stay last and over the limit")
	require.True(t, result.HasOther)
	require.False(t, result.IsTruncated)
	total := 0.0
	for _, row := range result.Rows {
		total += *row.Value
	}
	require.Equal(t, s.number("issue", "count", ""), total)

	result = s.one(reportRequest{blocks: queryBlock("a", "issue", "avg estimated", group(`{"field":"severity"}`)+`,"limit":2`)})
	require.Equal(t, []string{"s29=1800", "s28=1740"}, flat(result), "an average cannot be merged, and tasks it does not count make no group")
	require.False(t, result.HasOther)
	require.True(t, result.IsTruncated)

	result = s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(`{"field":"severity"}`)+`,"limit":3,"order":"label"`)})
	require.Equal(t, []string{"s00=30", "s01=29", "s02=28", "(other)=378", "(none)=1"}, flat(result))
}

func TestReportGroup_OrderByLabelKeepsTheLargestGroups(t *testing.T) {
	s := newReportSeed(t, "report-label")
	for title, count := range map[string]int{"beta": 3, "Alpha": 2, "gamma": 1} {
		severity := s.severity(s.idProject, title, "#000000")
		for range count {
			s.issue(seedIssue{idSeverity: severity})
		}
	}
	rest := group(`{"field":"severity"}`) + `,"limit":2`
	require.Equal(t, []string{"beta=3", "Alpha=2", "(other)=1"}, flat(s.one(reportRequest{blocks: queryBlock("a", "issue", "count", rest)})))
	require.Equal(t, []string{"Alpha=2", "beta=3", "(other)=1"}, flat(s.one(reportRequest{blocks: queryBlock("a", "issue", "count", rest+`,"order":"label"`)})))
}

func TestReportGroup_KeysCarryIdsColorAndColumns(t *testing.T) {
	s := newReportSeed(t, "report-keys")
	high := s.severity(s.idProject, "Scorching", "#ff0000")
	s.issue(seedIssue{idSeverity: high})
	s.issue(seedIssue{})
	result := s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(`{"field":"severity"},{"field":"isOpen"}`))})
	require.Equal(t, []model.ReportColumn{
		{Kind: "group", Field: "severity"}, {Kind: "group", Field: "isOpen"}, {Kind: "measure", Op: "count"},
	}, result.Columns)
	require.Equal(t, []model.ReportKey{
		{Label: "Scorching", Ids: []int64{high}, Color: "#ff0000"}, {Label: "true", Ids: []int64{}},
	}, result.Rows[0].Keys)
	require.Equal(t, model.ReportKey{Ids: []int64{}, IsNull: true}, result.Rows[1].Keys[0])
}

func TestReportGroup_SeriesHasTwelveValues(t *testing.T) {
	s := newReportSeed(t, "report-series")
	open, closed := s.state(s.idProject, "Rs open", false), s.state(s.idProject, "Rs closed", true)
	for i := range 15 {
		person := s.user(fmt.Sprintf("p%02d", i))
		for range 16 - i {
			s.issue(seedIssue{idState: open, idAssignee: person, tracked: 60})
		}
	}
	s.issue(seedIssue{idState: closed, idAssignee: 0, tracked: 60})

	result := s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(`{"field":"state"},{"field":"assignee"}`))})
	lines := flat(result)
	require.Len(t, lines, 14)
	require.Equal(t, "Rs open/p00=16", lines[0])
	require.Equal(t, "Rs open/p11=5", lines[11])
	require.Equal(t, []string{"Rs open/(other)=9", "Rs closed/(none)=1"}, lines[12:], "only existing combinations")
	require.True(t, result.HasOther)

	result = s.one(reportRequest{blocks: queryBlock("a", "issue", "avg tracked", group(`{"field":"state"},{"field":"assignee"}`))})
	require.Len(t, result.Rows, 13)
	require.False(t, result.HasOther)
	require.True(t, result.IsTruncated)
}

func TestReportGroup_PeopleWithTheSameNameStayApart(t *testing.T) {
	s := newReportSeed(t, "report-namesake")
	first, second := s.user("Jan Novak"), s.user("Jan Novak")
	s.issue(seedIssue{idAssignee: first, idAuthor: first})
	s.issue(seedIssue{idAssignee: first, idAuthor: first})
	s.issue(seedIssue{idAssignee: second, idAuthor: second})
	for _, field := range []string{"assignee", "author"} {
		result := s.one(reportRequest{blocks: queryBlock("a", "issue", "count", group(`{"field":"`+field+`"}`))})
		require.Equal(t, []string{"Jan Novak=2", "Jan Novak=1"}, flat(result))
		require.Equal(t, []int64{first}, result.Rows[0].Keys[0].Ids)
		require.Equal(t, []int64{second}, result.Rows[1].Keys[0].Ids)
	}
}

func TestReportGroup_SumWithoutPointsIsZeroAndSortsLast(t *testing.T) {
	s := newReportSeed(t, "report-points")
	none, some := s.severity(s.idProject, "a none", "#000000"), s.severity(s.idProject, "b some", "#000000")
	s.issue(seedIssue{idSeverity: none})
	s.issue(seedIssue{idSeverity: some, points: points(2)})
	block := func(limit int) string {
		return queryBlock("a", "issue", "sum points", group(`{"field":"severity"}`)+fmt.Sprintf(`,"limit":%d`, limit))
	}
	require.Equal(t, []string{"b some=2", "a none=0"}, flat(s.one(reportRequest{blocks: block(20)})))
	require.Equal(t, []string{"b some=2", "(other)=0"}, flat(s.one(reportRequest{blocks: block(1)})))
}

func TestReportGroup_ValueNamesMergeAcrossProjectsAndCase(t *testing.T) {
	s := newReportSeed(t, "report-merge-a")
	other := createProject(t, s.app, s.token, "report-merge-b")
	a, b, c := s.state(s.idProject, "Shipped", true), s.state(s.idProject, "Shipped", true), s.state(other, "shipped", true)
	s.issue(seedIssue{idState: a})
	s.issue(seedIssue{idState: b})
	s.issue(seedIssue{idState: c, idProject: other})
	red, blue := s.severity(other, "Hot", "#0000ff"), s.severity(s.idProject, "HOT", "#ff0000")
	s.issue(seedIssue{idSeverity: red, idProject: other})
	s.issue(seedIssue{idSeverity: red, idProject: other})
	s.issue(seedIssue{idSeverity: blue})
	scope := fmt.Sprintf("[%d,%d]", other, s.idProject)

	result := s.one(reportRequest{scope: scope, blocks: queryBlock("a", "issue", "count", group(`{"field":"state"}`))})
	require.Equal(t, []string{"Shipped=3", "(none)=3"}, flat(result))
	require.ElementsMatch(t, []int64{a, b, c}, result.Rows[0].Keys[0].Ids)

	result = s.one(reportRequest{scope: scope, blocks: queryBlock("a", "issue", "count", group(`{"field":"severity"}`))})
	require.Equal(t, []string{"Hot=3", "(none)=3"}, flat(result), "the most frequent spelling wins")
	require.Equal(t, "#ff0000", result.Rows[0].Keys[0].Color, "the color comes from the project with the lowest id")

	result = s.one(reportRequest{scope: scope, blocks: queryBlock("a", "issue", "count", group(`{"field":"project"}`))})
	require.Equal(t, []string{"report-merge-a=3", "report-merge-b=3"}, flat(result))
}
