package test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

func points(value int) *int { return &value }

func TestReportQuery_RejectsBadRequests(t *testing.T) {
	s := newReportSeed(t, "report-bad")
	valid := reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", "")}

	invalid := valid
	invalid.blocks = queryBlock("a", "issue", "count", `,"limit":0,"having":1`)
	status, raw := postReport(t, s.app, s.token, invalid.body())
	require.Equal(t, http.StatusBadRequest, status)
	var body struct {
		Code         string `json:"code"`
		Message      string `json:"message"`
		TranslateKey string `json:"translateKey"`
		Details      []struct{ Path, Message string }
	}
	require.NoError(t, json.Unmarshal([]byte(raw), &body))
	require.Equal(t, "REPORT_DEFINITION_INVALID", body.Code)
	require.Len(t, body.Details, 2)
	require.Contains(t, body.Message, "definition.blocks[0].query.limit")
	require.Contains(t, body.Message, "definition.blocks[0].query.having")

	require.Equal(t, http.StatusUnauthorized, Request(t, s.app, "POST", "/api/private/report/query", valid.body(), "").StatusCode)
	for name, tc := range map[string]struct {
		body   string
		status int
		code   string
	}{
		"unsupported version": {strings.Replace(valid.body(), `"v":1`, `"v":2`, 1), http.StatusUnprocessableEntity, "REPORT_VERSION_UNSUPPORTED"},
		"not JSON":            {`{"idProject"`, http.StatusBadRequest, "BAD_REQUEST"},
		"over 64 kB":          {strings.Replace(valid.body(), "{", "{"+strings.Repeat(" ", 64<<10), 1), http.StatusRequestEntityTooLarge, "REPORT_TOO_LARGE"},
	} {
		t.Run(name, func(t *testing.T) {
			res := Request(t, s.app, "POST", "/api/private/report/query", tc.body, s.token)
			require.Equal(t, tc.status, res.StatusCode)
			require.Equal(t, tc.code, errorCode(t, res))
		})
	}
}

func TestReportQuery_ProjectAccess(t *testing.T) {
	s := newReportSeed(t, "report-access")
	s.issue(seedIssue{})
	outsider := createUserAsAdmin(t, s.app, s.token, `{"name":"out","email":"report-out@test.sk","password":"secret1"}`)
	member := memberToken(t, s.app, s.token, s.idProject, "report-member@test.sk")
	body := reportRequest{project: s.idProject, blocks: queryBlock("a", "issue", "count", "")}

	status, _ := postReport(t, s.app, outsider, body.body())
	require.Equal(t, http.StatusForbidden, status)

	missing := body
	missing.project = 999999
	status, _ = postReport(t, s.app, s.token, missing.body())
	require.Equal(t, http.StatusNotFound, status, "an admin may read every project, but this one does not exist")
	status, _ = postReport(t, s.app, member, missing.body())
	require.Equal(t, http.StatusForbidden, status)

	res := s.queryAs(member, body)
	require.Equal(t, []string{"=1"}, flat(res.Results[0]))
	require.Equal(t, []model.ReportProject{{IdProject: s.idProject, Name: "report-access"}}, res.Meta.ProjectsIncluded)
	require.Zero(t, res.Meta.ProjectsExcludedCount)
	require.False(t, res.Meta.IsLimited)
}

func TestReportQuery_ScopeIsNarrowedToVisibleProjects(t *testing.T) {
	s := newReportSeed(t, "report-scope-a")
	other := createProject(t, s.app, s.token, "report-scope-b")
	s.issue(seedIssue{})
	s.issue(seedIssue{idProject: other})
	member := memberToken(t, s.app, s.token, s.idProject, "report-scope@test.sk")
	nobody := createUserAsAdmin(t, s.app, s.token, `{"name":"nobody","email":"report-nobody@test.sk","password":"secret1"}`)
	block := queryBlock("a", "issue", "count", "")

	list := fmt.Sprintf("[%d,%d,%d,999999]", s.idProject, s.idProject, other)
	res := s.queryAs(member, reportRequest{scope: list, blocks: block})
	require.Equal(t, []string{"=1"}, flat(res.Results[0]))
	require.Equal(t, 2, res.Meta.ProjectsExcludedCount, "a project that does not exist looks like a hidden one")
	require.False(t, res.Meta.IsLimited)

	res = s.queryAs(member, reportRequest{scope: `"all"`, blocks: block})
	require.Equal(t, []string{"=1"}, flat(res.Results[0]))
	require.Zero(t, res.Meta.ProjectsExcludedCount)
	require.True(t, res.Meta.IsLimited)

	res = s.queryAs(s.token, reportRequest{scope: `"all"`, blocks: block})
	require.False(t, res.Meta.IsLimited)
	require.GreaterOrEqual(t, *res.Results[0].Rows[0].Value, 2.0)

	for _, scope := range []string{`"all"`, list} {
		res = s.queryAs(nobody, reportRequest{scope: scope, blocks: block + "," + queryBlock("b", "issue", "avg tracked", "")})
		require.Equal(t, []string{"=0"}, flat(res.Results[0]))
		require.Equal(t, []string{"=-"}, flat(res.Results[1]))
		require.NotNil(t, res.Meta.ProjectsIncluded)
		require.Empty(t, res.Meta.ProjectsIncluded)
	}
}

func TestReportQuery_Measures(t *testing.T) {
	s := newReportSeed(t, "report-measures")
	require.Zero(t, s.number("issue", "count", ""))
	require.Zero(t, s.number("issue", "sum points", ""))

	s.issue(seedIssue{estimated: 8 * 3600, tracked: 3600, points: points(3)})
	s.issue(seedIssue{estimated: 8 * 3600, points: points(0)})
	s.issue(seedIssue{estimated: 104 * 3600, isSummary: true, tracked: 1800})
	s.issue(seedIssue{})

	require.Equal(t, 4.0, s.number("issue", "count", ""))
	require.Equal(t, 16.0*3600, s.number("issue", "sum estimated", ""), "summary tasks are left out")
	require.Equal(t, 8.0*3600, s.number("issue", "avg estimated", ""), "tasks without an estimate are left out")
	require.Equal(t, 5400.0, s.number("issue", "sum tracked", ""))
	require.Equal(t, 1350.0, s.number("issue", "avg tracked", ""))
	require.Equal(t, 3.0, s.number("issue", "sum points", ""))
	require.Equal(t, 1.5, s.number("issue", "avg points", ""), "tasks without points are left out")
}

func TestReportQuery_ShapeOfTheResult(t *testing.T) {
	s := newReportSeed(t, "report-shape")
	res := s.query(reportRequest{
		blocks: strings.Join([]string{
			queryBlock("a", "issue", "count", ""),
			`{"id":"t","type":"text","w":3,"text":"note"}`,
			queryBlock("b", "issue", "sum estimated", ""),
		}, ","),
	})
	require.Len(t, res.Results, 2, "a text block has no result")
	require.Equal(t, []model.ReportColumn{{Kind: "measure", Op: "sum", Field: "estimated"}}, res.Results[1].Columns)
	require.NotNil(t, res.Results[0].Warnings)

	res = s.query(reportRequest{
		blocks: queryBlock("a", "issue", "count", "") + "," + queryBlock("b", "issue", "count", ""),
		extra:  `,"blockIds":["b"]`,
	})
	require.Len(t, res.Results, 1)
	require.Equal(t, "b", res.Results[0].Id)
}
