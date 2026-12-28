package test

import (
	"fmt"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

func where(conditions string) string { return `,"where":{` + conditions + `}` }

func TestReportWhere_NamesAreResolvedInTheScope(t *testing.T) {
	s := newReportSeed(t, "report-names-a")
	other := createProject(t, s.app, s.token, "report-names-b")
	ready, done := s.state(s.idProject, "Ready", false), s.state(s.idProject, "Released", true)
	foreign := s.state(other, "Foreign", false)
	severity, issueType, sprint := s.severity(s.idProject, "Grave", "#000000"), s.issueType(s.idProject, "Chore"), s.sprint(s.idProject, "S1")
	s.issue(seedIssue{idState: ready, idSeverity: severity, idType: issueType, idSprint: sprint})
	s.issue(seedIssue{idState: done})
	s.issue(seedIssue{})
	s.issue(seedIssue{idProject: other, idState: foreign})

	count := func(conditions string) *model.ReportResult {
		return s.one(reportRequest{blocks: queryBlock("a", "issue", "count", where(conditions))})
	}
	for conditions, want := range map[string]string{
		`"states":["rEADY"]`:            "=1",
		`"states":["Ready","Released"]`: "=2",
		`"states":["Ready",null]`:       "=2",
		`"states":[null]`:               "=1",
		`"severities":["grave"]`:        "=1",
		`"severities":[null]`:           "=2",
		`"issueTypes":["chore"]`:        "=1",
		`"issueTypes":[null]`:           "=2",
		`"sprints":["s1"]`:              "=1",
		`"sprints":["s1",null]`:         "=3",
		`"sprints":[null]`:              "=2",
		`"isOpen":true`:                 "=2",
		`"isOpen":false`:                "=1",
	} {
		result := count(conditions)
		require.Equal(t, []string{want}, flat(result), conditions)
		require.Empty(t, result.Warnings, conditions)
	}

	unknown := func(values ...string) []model.ReportWarning {
		return []model.ReportWarning{{Code: "unknownValue", Values: values}}
	}
	result := count(`"states":["Gone"]`)
	require.Equal(t, []string{"=0"}, flat(result), "an unknown name must never mean no condition")
	require.Equal(t, unknown("Gone"), result.Warnings)
	result = count(`"states":["Foreign"]`)
	require.Equal(t, []string{"=0"}, flat(result))
	require.Equal(t, unknown("Foreign"), result.Warnings, "a name from outside the scope is not known")
	result = count(`"states":["Gone","Ready"],"severities":["Gone too","Grave"]`)
	require.Equal(t, []string{"=1"}, flat(result))
	require.ElementsMatch(t, []string{"Gone", "Gone too"}, result.Warnings[0].Values)
	result = count(`"states":["Gone",null]`)
	require.Equal(t, []string{"=1"}, flat(result), "null is a known value")
	require.Equal(t, unknown("Gone"), result.Warnings)
}

func TestReportWhere_PeopleAndProjects(t *testing.T) {
	s := newReportSeed(t, "report-people-a")
	other := createProject(t, s.app, s.token, "report-people-b")
	jan, eva := s.user("Jan"), s.user("Eva")
	s.issue(seedIssue{idAssignee: jan, idAuthor: eva})
	s.issue(seedIssue{idAssignee: eva})
	s.issue(seedIssue{idProject: other})
	scope := fmt.Sprintf("[%d,%d]", s.idProject, other)
	for conditions, want := range map[string]string{
		fmt.Sprintf(`"assignees":[%d]`, jan):                             "=1",
		fmt.Sprintf(`"assignees":[%d,null]`, jan):                        "=2",
		`"assignees":[null]`:                                             "=1",
		fmt.Sprintf(`"authors":[%d]`, eva):                               "=1",
		fmt.Sprintf(`"assignees":[%d,%d],"authors":[%d]`, jan, eva, eva): "=1",
		fmt.Sprintf(`"projects":[%d]`, other):                            "=1",
		`"projects":[999999]`:                                            "=0",
		fmt.Sprintf(`"projects":[%d,%d]`, s.idProject, other):            "=3",
	} {
		result := s.one(reportRequest{scope: scope, blocks: queryBlock("a", "issue", "count", where(conditions))})
		require.Equal(t, []string{want}, flat(result), conditions)
	}
	hidden := s.one(reportRequest{blocks: queryBlock("a", "issue", "count", where(fmt.Sprintf(`"projects":[%d]`, other)))})
	require.Equal(t, []string{"=0"}, flat(hidden), "a condition cannot widen the scope")
}

func TestReportTags_EveryConditionMustHold(t *testing.T) {
	s := newReportSeed(t, "report-tags")
	bug, api, ui := s.tag(s.idProject, "bug"), s.tag(s.idProject, "api"), s.tag(s.idProject, "ui")
	s.issue(seedIssue{idsTag: []int64{bug, api}})
	s.issue(seedIssue{idsTag: []int64{bug}})
	s.issue(seedIssue{idsTag: []int64{api, ui}})
	s.issue(seedIssue{})
	filters := `[{"id":"tag","control":"tags","targets":{"issue":"tag"}}]`
	byTag := group(`{"field":"tag"}`)

	run := func(rest, value string) *model.ReportResult {
		extra := ""
		if value != "" {
			extra = `,"filterValues":{"tag":` + value + `}`
		}
		return s.one(reportRequest{filters: filters, blocks: queryBlock("a", "issue", "count", rest), extra: extra})
	}
	require.Equal(t, []string{"api=2", "bug=2", "ui=1", "(none)=1"}, flat(run(byTag, "")))
	require.Equal(t, []string{"bug=2"}, flat(run(byTag+where(`"tags":["bug"]`), "")), "only the chosen tags make groups")
	require.Equal(t, []string{"bug=2", "(none)=1"}, flat(run(byTag+where(`"tags":["bug",null]`), "")))
	require.Equal(t, []string{"(none)=1"}, flat(run(byTag+where(`"tags":[null]`), "")))
	require.Equal(t, []string{"=1"}, flat(run(where(`"tags":["bug"]`), `["api"]`)), "the block and the filter both apply")
	require.Equal(t, []string{"api=1", "bug=1"}, flat(run(byTag+where(`"tags":["bug"]`), `["api"]`)))
	require.Equal(t, []string{"=0"}, flat(run(where(`"tags":["bug"]`), `["nope"]`)))
	require.Empty(t, run(byTag+where(`"tags":["bug"]`), `[null]`).Rows)

	result := run(byTag+`,"limit":1`, "")
	require.Equal(t, []string{"api=2", "(none)=1"}, flat(result), "tags overlap, so the rest is not summed up")
	require.False(t, result.HasOther)
	require.True(t, result.IsTruncated)
}

func TestReportFilters_TargetsExceptionsAndDefaults(t *testing.T) {
	s := newReportSeed(t, "report-filters")
	jan, eva := s.user("Jan"), s.user("Eva")
	first := s.issue(seedIssue{idAssignee: jan, idAuthor: eva})
	s.issue(seedIssue{idAssignee: eva, idAuthor: eva})
	unassigned := s.issue(seedIssue{idAuthor: jan})
	s.track(first, jan, 60, "2026-05-01 10:00")
	s.track(unassigned, eva, 60, "2026-05-01 10:00")

	who := func(fallback string) string {
		return fmt.Sprintf(`[{"id":"who","control":"users","targets":{"issue":"assignee","track":"user"}%s}]`, fallback)
	}
	block := func(entity, exception string) string {
		return fmt.Sprintf(`{"id":"a","type":"number","w":3,"filters":{%s},"query":{"entity":"%s","measure":{"op":"count"}}}`, exception, entity)
	}
	run := func(filters, block, value string) []string {
		extra := ""
		if value != "" {
			extra = `,"filterValues":{"who":` + value + `}`
		}
		return flat(s.one(reportRequest{filters: filters, blocks: block, extra: extra}))
	}
	janOnly := fmt.Sprintf(`[%d]`, jan)
	fallback := fmt.Sprintf(`,"default":[%d]`, jan)

	require.Equal(t, []string{"=3"}, run(who(""), block("issue", ""), ""))
	require.Equal(t, []string{"=1"}, run(who(""), block("issue", ""), janOnly))
	require.Equal(t, []string{"=1"}, run(who(""), block("track", ""), janOnly))
	require.Equal(t, []string{"=3"}, run(who(""), block("issue", `"who":null`), janOnly), "the block switches the filter off")
	require.Equal(t, []string{"=2"}, run(who(""), block("issue", `"who":"author"`), fmt.Sprintf(`[%d]`, eva)), "the block points it at another field")
	require.Equal(t, []string{"=1"}, run(who(fallback), block("issue", ""), ""), "default")
	require.Equal(t, []string{"=3"}, run(who(fallback), block("issue", ""), "null"), "null lifts the default")
	require.Equal(t, []string{"=2"}, run(who(""), block("issue", ""), fmt.Sprintf(`[null,%d]`, jan)))
	require.Equal(t, []string{"=1"}, run(who(""), block("track", ""), fmt.Sprintf(`[null,%d]`, jan)), "null means nobody for time entries")
	require.Equal(t, []string{"=0"}, run(who(""), block("track", ""), `[null]`))
	require.Equal(t, []string{"=0"}, run(who(""), block("issue", `"who":"author"`), `[null]`))

	issueOnly := `[{"id":"who","control":"users","targets":{"issue":"assignee"}}]`
	require.Equal(t, []string{"=2"}, run(issueOnly, block("track", ""), janOnly), "a filter without a target for the entity is not applied")
}

func TestReportFilters_IntersectWithWhere(t *testing.T) {
	s := newReportSeed(t, "report-intersect")
	ready, done := s.state(s.idProject, "Ready", false), s.state(s.idProject, "Released", true)
	s.issue(seedIssue{idState: ready, createdAt: "2026-03-10 12:00"})
	s.issue(seedIssue{idState: done, createdAt: "2026-03-20 12:00"})
	s.issue(seedIssue{idState: ready})
	filters := `[{"id":"state","control":"states","targets":{"issue":"state"}},{"id":"period","control":"dateRange","targets":{"issue":"createdAt"}}]`
	run := func(conditions, values string) []string {
		return flat(s.one(reportRequest{
			filters: filters, blocks: queryBlock("a", "issue", "count", where(conditions)), extra: `,"filterValues":{` + values + `}`,
		}))
	}
	require.Equal(t, []string{"=2"}, run(`"states":["Ready","Released"]`, `"state":["Ready"]`))
	require.Equal(t, []string{"=0"}, run(`"states":["Released"]`, `"state":["Ready"]`), "an empty intersection is never no condition")
	require.Equal(t, []string{"=0"}, run(`"states":["Ready",null]`, `"state":["Released"]`))
	require.Equal(t, []string{"=1"}, run(`"createdAt":{"from":"2026-03-15"}`, `"period":{"to":"2026-03-31"}`))
	require.Equal(t, []string{"=1"}, run(`"createdAt":{"within":"24h"}`, `"period":{"from":"2026-01-01"}`))
	require.Equal(t, []string{"=1"}, run(`"createdAt":{"from":"2026-01-01"}`, `"period":{"within":"24h"}`), "the later start wins")
	require.Equal(t, []string{"=0"}, run(`"createdAt":{"within":"24h"}`, `"period":{"to":"2026-03-31"}`))
}
