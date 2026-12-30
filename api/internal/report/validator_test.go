package report

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/stretchr/testify/require"
)

const reportFilters = `[
	{"id":"period","control":"dateRange","targets":{"issue":"createdAt","track":"startAt"},"default":{"within":"30d"}},
	{"id":"who","control":"users","targets":{"issue":"assignee","track":"user"}},
	{"id":"writer","control":"users","targets":{"issue":"author"}}
]`

func reportBody(filters, blocks, extra string) string {
	return fmt.Sprintf(`{"idProject":1,"tz":"Europe/Bratislava","definition":{"v":1,"filters":%s,"blocks":[%s]}%s}`, filters, blocks, extra)
}

func reportBlock(blockType, query string) string {
	return fmt.Sprintf(`{"id":"b1","type":"%s","title":"T","w":6,"query":%s}`, blockType, query)
}

func reportIssueQuery(rest string) string {
	return `{"entity":"issue","measure":{"op":"count"}` + rest + `}`
}

func detailPaths(t *testing.T, err error) []string {
	t.Helper()
	var appErr *errs.Error
	require.True(t, errs.As(err, &appErr), "%v", err)
	require.Equal(t, "REPORT_DEFINITION_INVALID", appErr.Code)
	paths := []string{}
	for _, detail := range appErr.Details {
		require.NotEmpty(t, detail.Message)
		paths = append(paths, detail.Path)
	}
	return paths
}

func TestParseReportQuery_AcceptsTheWholeLanguage(t *testing.T) {
	blocks := strings.Join([]string{
		`{"id":"b1","type":"number","title":"Open","w":3,"filters":{"period":null,"who":"author"},"query":{"entity":"issue","measure":{"op":"count"},"where":{"isOpen":true,"states":["Done",null],"assignees":[null,5],"authors":[5],"projects":[1],"sprints":["S1"],"createdAt":{"from":"2026-01-01","to":"2026-01-01"},"updatedAt":{"within":"2h"}}}}`,
		`{"id":"b2","type":"line","title":"Hours","w":12,"query":{"entity":"track","measure":{"op":"sum","field":"tracked"},"groupBy":[{"field":"startAt","bucket":"week"},{"field":"user"}],"where":{"users":[5],"startAt":{"from":"2026-01-01"}},"limit":100,"order":"label"}}`,
		`{"id":"b3","type":"text","w":12,"text":"note"}`,
	}, ",")
	req, err := parseQuery([]byte(reportBody(reportFilters, blocks, `,"filterValues":{"period":null,"who":[null,5]},"blockIds":["b2"]`)), nil)
	require.NoError(t, err)

	require.Equal(t, int64(1), *req.IdProject)
	require.Equal(t, "Europe/Bratislava", req.Tz)
	require.Equal(t, []string{"b2"}, req.IdsBlock)
	require.Len(t, req.Definition.Filters, 3)
	require.Len(t, req.Definition.Blocks, 3)
	require.Nil(t, req.Definition.Blocks[2].Query)
	first := req.Definition.Blocks[0]
	require.Nil(t, first.Filters["period"])
	require.Equal(t, "author", *first.Filters["who"])
	require.Equal(t, 20, first.Query.Limit)
	require.Equal(t, "value", first.Query.Order)
	require.Equal(t, []string{"Done"}, first.Query.Where["state"].Names)
	require.True(t, first.Query.Where["state"].HasNull)
	require.Equal(t, []int64{5}, first.Query.Where["assignee"].Ids)
	value, isSet := req.FilterValues["period"]
	require.True(t, isSet)
	require.Nil(t, value)
}

func TestParseReportQuery_ReportsThePathOfEveryMistake(t *testing.T) {
	issue := func(rest string) string { return reportBody("[]", reportBlock("bar", reportIssueQuery(rest)), "") }
	number := func(rest string) string {
		return reportBody(reportFilters, reportBlock("number", reportIssueQuery(rest)), "")
	}
	filter := func(filter string) string { return reportBody("["+filter+"]", "", "") }
	many := func(count int, item func(int) string) string {
		items := make([]string, count)
		for i := range items {
			items[i] = item(i)
		}
		return strings.Join(items, ",")
	}
	const query = "definition.blocks[0].query"

	cases := []struct {
		name  string
		body  string
		paths []string
	}{
		{"unknown top key", reportBody("[]", "", `,"extra":1`), []string{"extra"}},
		{"unknown definition key", `{"idProject":1,"tz":"UTC","definition":{"v":1,"filters":[],"blocks":[],"x":1}}`, []string{"definition.x"}},
		{"missing definition", `{"idProject":1,"tz":"UTC"}`, []string{"definition"}},
		{"missing version", `{"idProject":1,"tz":"UTC","definition":{"filters":[],"blocks":[]}}`, []string{"definition.v"}},
		{"missing blocks", `{"idProject":1,"tz":"UTC","definition":{"v":1,"filters":[]}}`, []string{"definition.blocks"}},
		{"no project and no scope", `{"tz":"UTC","definition":{"v":1,"filters":[],"blocks":[]}}`, []string{"idProject"}},
		{"project and scope", reportBody("[]", "", `,"scope":{"projects":"all"}`), []string{"scope"}},
		{"empty scope", `{"scope":{"projects":[]},"tz":"UTC","definition":{"v":1,"filters":[],"blocks":[]}}`, []string{"scope.projects"}},
		{"wrong scope word", `{"scope":{"projects":"some"},"tz":"UTC","definition":{"v":1,"filters":[],"blocks":[]}}`, []string{"scope.projects"}},
		{"unknown block key", reportBody("[]", `{"id":"b1","type":"text","w":3,"text":"a","html":"b"}`, ""), []string{"definition.blocks[0].html"}},
		{"unknown block type", reportBody("[]", reportBlock("gauge", reportIssueQuery("")), ""), []string{"definition.blocks[0].type"}},
		{"wrong width", reportBody("[]", `{"id":"b1","type":"text","w":5,"text":"a"}`, ""), []string{"definition.blocks[0].w"}},
		{"long text", reportBody("[]", `{"id":"b1","type":"text","w":3,"text":"`+strings.Repeat("a", 501)+`"}`, ""), []string{"definition.blocks[0].text"}},
		{"text with a query", reportBody("[]", `{"id":"b1","type":"text","w":3,"text":"a","query":{}}`, ""), []string{"definition.blocks[0].query"}},
		{"number without a query", reportBody("[]", `{"id":"b1","type":"number","w":3}`, ""), []string{query}},
		{"repeated block id", reportBody("[]", many(2, func(int) string { return `{"id":"b1","type":"text","w":3,"text":"a"}` }), ""), []string{"definition.blocks[1].id"}},
		{"too many blocks", reportBody("[]", many(25, func(i int) string { return fmt.Sprintf(`{"id":"b%d","type":"text","w":3,"text":"a"}`, i) }), ""), []string{"definition.blocks"}},
		{"unknown entity", reportBody("[]", reportBlock("number", `{"entity":"user","measure":{"op":"count"}}`), ""), []string{query + ".entity"}},
		{"unknown op", reportBody("[]", reportBlock("number", `{"entity":"issue","measure":{"op":"max","field":"points"}}`), ""), []string{query + ".measure"}},
		{"measure of another entity", reportBody("[]", reportBlock("number", `{"entity":"track","measure":{"op":"sum","field":"points"}}`), ""), []string{query + ".measure"}},
		{"count with a field", reportBody("[]", reportBlock("number", `{"entity":"issue","measure":{"op":"count","field":"points"}}`), ""), []string{query + ".measure"}},
		{"unknown query key", number(`,"having":1`), []string{query + ".having"}},
		{"number with a group", number(`,"groupBy":[{"field":"state"}]`), []string{query + ".groupBy"}},
		{"bar without a group", issue(""), []string{query + ".groupBy"}},
		{"pie with two groups", reportBody("[]", reportBlock("pie", reportIssueQuery(`,"groupBy":[{"field":"state"},{"field":"tag"}]`)), ""), []string{query + ".groupBy"}},
		{"unknown group field", issue(`,"groupBy":[{"field":"color"}]`), []string{query + ".groupBy[0].field"}},
		{"group field of another entity", issue(`,"groupBy":[{"field":"user"}]`), []string{query + ".groupBy[0].field"}},
		{"same field twice", issue(`,"groupBy":[{"field":"state"},{"field":"state"}]`), []string{query + ".groupBy[1].field"}},
		{"time as the second field", issue(`,"groupBy":[{"field":"state"},{"field":"createdAt","bucket":"day"}]`), []string{query + ".groupBy[1].field"}},
		{"time without a bucket", issue(`,"groupBy":[{"field":"createdAt"}]`), []string{query + ".groupBy[0].bucket"}},
		{"unknown bucket", issue(`,"groupBy":[{"field":"createdAt","bucket":"year"}]`), []string{query + ".groupBy[0].bucket"}},
		{"bucket on a name field", issue(`,"groupBy":[{"field":"state","bucket":"day"}]`), []string{query + ".groupBy[0].bucket"}},
		{"limit over the maximum", issue(`,"groupBy":[{"field":"state"}],"limit":101`), []string{query + ".limit"}},
		{"zero limit", issue(`,"groupBy":[{"field":"state"}],"limit":0`), []string{query + ".limit"}},
		{"unknown order", issue(`,"groupBy":[{"field":"state"}],"order":"size"`), []string{query + ".order"}},
		{"unknown where key", number(`,"where":{"title":["a"]}`), []string{query + ".where.title"}},
		{"where key of another entity", number(`,"where":{"users":[1]}`), []string{query + ".where.users"}},
		{"empty list", number(`,"where":{"states":[]}`), []string{query + ".where.states"}},
		{"null instead of a condition", number(`,"where":{"states":null}`), []string{query + ".where.states"}},
		{"number in a list of names", number(`,"where":{"states":["a",1]}`), []string{query + ".where.states[1]"}},
		{"NUL in a title", reportBody("[]", `{"id":"b1","type":"text","title":"a\u0000","w":3,"text":"a"}`, ""), []string{"definition.blocks[0].title"}},
		{"NUL in a text", reportBody("[]", `{"id":"b1","type":"text","w":3,"text":"a\u0000"}`, ""), []string{"definition.blocks[0].text"}},
		{"NUL in a block id", reportBody("[]", `{"id":"b\u0000","type":"text","w":3,"text":"a"}`, ""), []string{"definition.blocks[0].id"}},
		{"NUL in a filter id", filter(`{"id":"f\u0000","control":"states","targets":{"issue":"state"}}`), []string{"definition.filters[0].id"}},
		{"NUL in a name", number(`,"where":{"states":["a\u0000"]}`), []string{query + ".where.states[0]"}},
		{"null author", number(`,"where":{"authors":[null]}`), []string{query + ".where.authors[0]"}},
		{"null project", number(`,"where":{"projects":[null]}`), []string{query + ".where.projects[0]"}},
		{"fractional id", number(`,"where":{"authors":[1.5]}`), []string{query + ".where.authors[0]"}},
		{"too many values", number(`,"where":{"authors":[` + many(101, func(i int) string { return fmt.Sprint(i + 1) }) + `]}`), []string{query + ".where.authors"}},
		{"flag as a word", number(`,"where":{"isOpen":"yes"}`), []string{query + ".where.isOpen"}},
		{"from together with within", number(`,"where":{"createdAt":{"from":"2026-01-01","within":"3d"}}`), []string{query + ".where.createdAt"}},
		{"empty period", number(`,"where":{"createdAt":{}}`), []string{query + ".where.createdAt"}},
		{"reversed period", number(`,"where":{"createdAt":{"from":"2026-01-02","to":"2026-01-01"}}`), []string{query + ".where.createdAt"}},
		{"instant instead of a day", number(`,"where":{"createdAt":{"from":"2026-01-01T00:00:00Z"}}`), []string{query + ".where.createdAt.from"}},
		{"bad window", number(`,"where":{"createdAt":{"within":"-3d"}}`), []string{query + ".where.createdAt.within"}},
		{"unknown control", filter(`{"id":"f","control":"slider","targets":{"issue":"state"}}`), []string{"definition.filters[0].control"}},
		{"filter without targets", filter(`{"id":"f","control":"states","targets":{}}`), []string{"definition.filters[0].targets"}},
		{"target of another kind", filter(`{"id":"f","control":"states","targets":{"issue":"severity"}}`), []string{"definition.filters[0].targets.issue"}},
		{"target of an unknown entity", filter(`{"id":"f","control":"states","targets":{"user":"state"}}`), []string{"definition.filters[0].targets.user"}},
		{"empty default", filter(`{"id":"f","control":"states","targets":{"issue":"state"},"default":[]}`), []string{"definition.filters[0].default"}},
		{"null default without an assignee target", filter(`{"id":"f","control":"users","targets":{"issue":"author"},"default":[null]}`), []string{"definition.filters[0].default[0]"}},
		{"repeated filter id", filter(`{"id":"f","control":"states","targets":{"issue":"state"}},{"id":"f","control":"tags","targets":{"issue":"tag"}}`), []string{"definition.filters[1].id"}},
		{"too many filters", filter(many(9, func(i int) string {
			return fmt.Sprintf(`{"id":"f%d","control":"states","targets":{"issue":"state"}}`, i)
		})), []string{"definition.filters"}},
		{"exception for an unknown filter", reportBody("[]", `{"id":"b1","type":"number","w":3,"filters":{"f":null},"query":`+reportIssueQuery("")+`}`, ""), []string{"definition.blocks[0].filters.f"}},
		{"exception to another kind", reportBody(reportFilters, `{"id":"b1","type":"number","w":3,"filters":{"period":"author"},"query":`+reportIssueQuery("")+`}`, ""), []string{"definition.blocks[0].filters.period"}},
		{"value of an unknown filter", reportBody(reportFilters, "", `,"filterValues":{"x":[1]}`), []string{"filterValues.x"}},
		{"value of another kind", reportBody(reportFilters, "", `,"filterValues":{"who":["Jan"]}`), []string{"filterValues.who[0]"}},
		{"empty filter value", reportBody(reportFilters, "", `,"filterValues":{"who":[]}`), []string{"filterValues.who"}},
		{"null user without an assignee target", reportBody(reportFilters, "", `,"filterValues":{"writer":[null]}`), []string{"filterValues.writer[0]"}},
		{"unknown block in blockIds", reportBody("[]", "", `,"blockIds":["b9"]`), []string{"blockIds[0]"}},
		{"empty blockIds", reportBody("[]", "", `,"blockIds":[]`), []string{"blockIds"}},
		{"several mistakes at once", reportBody("[]", reportBlock("bar", `{"entity":"issue","measure":{"op":"sum"},"groupBy":[{"field":"x"}],"limit":0}`), `,"extra":1`),
			[]string{"extra", query + ".measure", query + ".groupBy[0].field", query + ".limit"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			require.True(t, json.Valid([]byte(tc.body)), tc.body)
			_, err := parseQuery([]byte(tc.body), nil)
			require.ElementsMatch(t, tc.paths, detailPaths(t, err))
		})
	}
}

func TestParseReportQuery_NullUserIsAllowedThroughABlockRedirect(t *testing.T) {
	block := `{"id":"b1","type":"number","w":3,"filters":{"writer":"assignee"},"query":` + reportIssueQuery("") + `}`
	req, err := parseQuery([]byte(reportBody(reportFilters, block, `,"filterValues":{"writer":[null]}`)), nil)
	require.NoError(t, err)
	require.True(t, req.FilterValues["writer"].HasNull)
}

func TestParseReportQuery_DefinitionSizeLimit(t *testing.T) {
	blocks := make([]string, 24)
	for i := range blocks {
		blocks[i] = fmt.Sprintf(`{"id":"b%d","type":"text","title":"%s","w":3,"text":"a"}`, i, strings.Repeat("t", 1400))
	}
	_, err := parseQuery([]byte(reportBody("[]", strings.Join(blocks, ","), "")), nil)
	require.Equal(t, []string{"definition"}, detailPaths(t, err))
}

func TestParseReportQuery_OtherErrors(t *testing.T) {
	for body, code := range map[string]string{
		`{"idProject":`: "BAD_REQUEST",
		`{} {}`:         "BAD_REQUEST",
		`[]`:            "REPORT_DEFINITION_INVALID",
		`{"idProject":1,"tz":"UTC","definition":{"v":2,"panels":[]}}`: "REPORT_VERSION_UNSUPPORTED",
	} {
		_, err := parseQuery([]byte(body), nil)
		var appErr *errs.Error
		require.True(t, errs.As(err, &appErr), body)
		require.Equal(t, code, appErr.Code, body)
	}
}

func TestParseReportQuery_MessageListsTheFirstTenMistakes(t *testing.T) {
	blocks := make([]string, 12)
	for i := range blocks {
		blocks[i] = fmt.Sprintf(`{"id":"b%d","type":"text","w":5,"text":"a"}`, i)
	}
	_, err := parseQuery([]byte(reportBody("[]", strings.Join(blocks, ","), "")), nil)
	var appErr *errs.Error
	require.True(t, errs.As(err, &appErr))
	require.Len(t, appErr.Details, 12)
	require.Contains(t, appErr.Message, "definition.blocks[9].w")
	require.NotContains(t, appErr.Message, "definition.blocks[10].w")
	require.Contains(t, appErr.Message, "2 more")
}
