package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"
)

const (
	reportUrl             = "/api/private/report"
	migrationBeforeReport = 20261228190000
	simpleDefinition      = `{"v":1,"filters":[],"blocks":[{"id":"n","type":"number","title":"All","w":4,"query":{"entity":"issue","measure":{"op":"count"}}}]}`
)

// starterDefinition mirrors what the client creates with the "New report" button.
const starterDefinition = `{"v":1,
	"filters":[
		{"id":"period","control":"dateRange","targets":{"issue":"createdAt","track":"startAt"},"default":{"within":"30d"}},
		{"id":"people","control":"users","targets":{"issue":"assignee","track":"user"}}
	],
	"blocks":[
		{"id":"open","type":"number","title":"Open tasks","w":4,"filters":{"period":null},"query":{"entity":"issue","measure":{"op":"count"},"where":{"isOpen":true}}},
		{"id":"tracked","type":"number","title":"Tracked time","w":4,"query":{"entity":"track","measure":{"op":"sum","field":"tracked"}}},
		{"id":"new","type":"number","title":"New tasks","w":4,"query":{"entity":"issue","measure":{"op":"count"}}},
		{"id":"by-status","type":"bar","title":"Open tasks by status","w":6,"filters":{"period":null},"query":{"entity":"issue","measure":{"op":"count"},"groupBy":[{"field":"state"}],"where":{"isOpen":true}}},
		{"id":"by-severity","type":"pie","title":"Open tasks by severity","w":6,"filters":{"period":null},"query":{"entity":"issue","measure":{"op":"count"},"groupBy":[{"field":"severity"}],"where":{"isOpen":true}}},
		{"id":"new-by-week","type":"line","title":"New tasks by week","w":12,"query":{"entity":"issue","measure":{"op":"count"},"groupBy":[{"field":"createdAt","bucket":"week"}]}},
		{"id":"tracked-by-person","type":"table","title":"Tracked time by person","w":12,"query":{"entity":"track","measure":{"op":"sum","field":"tracked"},"groupBy":[{"field":"user"}]}}
	]}`

func (s *reportSeed) call(token, method, url, body string) (int, string) {
	s.t.Helper()
	res := Request(s.t, s.app, method, url, body, token)
	return res.StatusCode, readBody(s.t, res)
}

func (s *reportSeed) requireCall(status int, token, method, url, body string) string {
	s.t.Helper()
	got, raw := s.call(token, method, url, body)
	require.Equal(s.t, status, got, raw)
	return raw
}

func (s *reportSeed) requireCode(status int, code, token, method, url, body string) {
	s.t.Helper()
	raw := s.requireCall(status, token, method, url, body)
	var parsed struct {
		Code string `json:"code"`
	}
	require.NoError(s.t, json.Unmarshal([]byte(raw), &parsed))
	require.Equal(s.t, code, parsed.Code)
}

func (s *reportSeed) createBody(name, rest, definition string) string {
	return fmt.Sprintf(`{"idProject":%d,"name":%q%s,"definition":%s}`, s.idProject, name, rest, definition)
}

func (s *reportSeed) decode(raw string) model.Report {
	s.t.Helper()
	var report model.Report
	require.NoError(s.t, json.Unmarshal([]byte(raw), &report))
	return report
}

func (s *reportSeed) createReport(token, name string, isShared bool) model.Report {
	s.t.Helper()
	body := s.createBody(name, fmt.Sprintf(`,"isShared":%t`, isShared), simpleDefinition)
	return s.decode(s.requireCall(http.StatusCreated, token, "POST", reportUrl, body))
}

func (s *reportSeed) loadReports(token string) []model.Report {
	s.t.Helper()
	raw := s.requireCall(http.StatusOK, token, "GET", fmt.Sprintf("%s?idProject=%d", reportUrl, s.idProject), "")
	var reports []model.Report
	require.NoError(s.t, json.Unmarshal([]byte(raw), &reports))
	require.NotNil(s.t, reports)
	return reports
}

func reportPath(report model.Report) string { return fmt.Sprintf("%s/%d", reportUrl, report.IdReport) }

func (s *reportSeed) member(name string) string {
	return memberToken(s.t, s.app, s.token, s.idProject, name+"@test.sk")
}

func (s *reportSeed) role(email, role string) {
	s.requireCall(http.StatusOK, s.token, "PATCH",
		fmt.Sprintf("/api/private/project/%d/member/user/%d", s.idProject, idOfUser(s.t, s.app, s.token, email)), fmt.Sprintf(`{"role":%q}`, role))
}

func (s *reportSeed) removeMember(email string) {
	status, raw := s.call(s.token, "DELETE", fmt.Sprintf("/api/private/project/%d/member/user/%d", s.idProject, idOfUser(s.t, s.app, s.token, email)), "")
	require.Less(s.t, status, 300, raw)
}

func TestReportValidate(t *testing.T) {
	s := newReportSeed(t, "report-validate")
	validate := reportUrl + "/validate"
	wrap := func(definition string) string { return `{"definition":` + definition + `}` }

	s.requireCall(http.StatusNoContent, s.token, "POST", validate, wrap(simpleDefinition))
	s.requireCall(http.StatusNoContent, s.token, "POST", validate, wrap(starterDefinition))
	s.requireCode(http.StatusUnprocessableEntity, "REPORT_VERSION_UNSUPPORTED", s.token, "POST", validate, wrap(`{"v":2}`))
	s.requireCode(http.StatusBadRequest, "BAD_REQUEST", s.token, "POST", validate, `{`)
	s.requireCode(http.StatusRequestEntityTooLarge, "REPORT_TOO_LARGE", s.token, "POST", validate, strings.Repeat(" ", 64<<10)+wrap(simpleDefinition))

	broken := `{"v":1,"filters":[],"blocks":[{"id":"","type":"text","w":5,"text":"a"}]}`
	details := func(raw string) (paths []string) {
		var body struct {
			Code    string
			Details []struct{ Path string }
		}
		require.NoError(t, json.Unmarshal([]byte(raw), &body))
		require.Equal(t, "REPORT_DEFINITION_INVALID", body.Code)
		for _, detail := range body.Details {
			paths = append(paths, detail.Path)
		}
		return paths
	}
	validated := details(s.requireCall(http.StatusBadRequest, s.token, "POST", validate, wrap(broken)))
	queried := details(s.requireCall(http.StatusBadRequest, s.token, "POST", reportUrl+"/query", fmt.Sprintf(`{"idProject":%d,"tz":"UTC","definition":%s}`, s.idProject, broken)))
	require.Len(t, validated, 2)
	require.Equal(t, queried, validated)
}

func TestReportStore_CreateAndRead(t *testing.T) {
	s := newReportSeed(t, "report-create")
	member := s.member("report-create-member")

	body := s.createBody("  Weekly  ", `,"description":" For the team "`, starterDefinition)
	created := s.decode(s.requireCall(http.StatusCreated, member, "POST", reportUrl, body))
	require.Equal(t, "Weekly", created.Name)
	require.Equal(t, "For the team", created.Description)
	require.Equal(t, s.idProject, created.IdProject)
	require.False(t, created.IsShared)
	require.Equal(t, "report-create-member@test.sk", created.CreateByName)
	require.False(t, created.UpdateAt.IsZero())

	read := s.decode(s.requireCall(http.StatusOK, member, "GET", reportPath(created), ""))
	require.JSONEq(t, starterDefinition, string(read.Definition))
	read.Definition, created.Definition = nil, nil
	require.Equal(t, created, read)
}

func TestReportStore_RejectsInvalidReports(t *testing.T) {
	s := newReportSeed(t, "report-create-invalid")
	for name, body := range map[string]string{
		"blank name":           s.createBody("  ", "", simpleDefinition),
		"long name":            s.createBody(strings.Repeat("č", 101), "", simpleDefinition),
		"NUL in name":          strings.Replace(s.createBody("x", "", simpleDefinition), `"name":"x"`, `"name":"x\u0000"`, 1),
		"NUL in description":   s.createBody("x", `,"description":"a\u0000"`, simpleDefinition),
		"long description":     s.createBody("x", `,"description":"`+strings.Repeat("a", 501)+`"`, simpleDefinition),
		"sharing as a word":    s.createBody("x", `,"isShared":"yes"`, simpleDefinition),
		"unknown key":          s.createBody("x", `,"color":"red"`, simpleDefinition),
		"broken definition":    s.createBody("x", "", `{"v":1,"filters":[],"blocks":[{}]}`),
		"without a definition": fmt.Sprintf(`{"idProject":%d,"name":"x"}`, s.idProject),
		"without a project":    `{"name":"x","definition":` + simpleDefinition + `}`,
	} {
		t.Run(name, func(*testing.T) {
			s.requireCode(http.StatusBadRequest, "REPORT_DEFINITION_INVALID", s.token, "POST", reportUrl, body)
		})
	}
	require.Empty(t, s.loadReports(s.token))

	s.requireCall(http.StatusCreated, s.token, "POST", reportUrl, s.createBody(strings.Repeat("č", 100), "", simpleDefinition))
	surrogate := strings.Replace(simpleDefinition, `"All"`, `"\ud800"`, 1)
	s.requireCall(http.StatusCreated, s.token, "POST", reportUrl, s.createBody("surrogate", "", surrogate))
}

func TestReportStore_WhoSeesAReport(t *testing.T) {
	s := newReportSeed(t, "report-visibility")
	author, other := s.member("report-vis-author"), s.member("report-vis-other")
	viewer := s.member("report-vis-viewer")
	s.role("report-vis-viewer@test.sk", "viewer")
	outsider := createUserAsAdmin(t, s.app, s.token, `{"name":"out","email":"report-vis-out@test.sk","password":"secret1"}`)

	private := s.createReport(author, "Alpha", false)
	s.createReport(author, "Zeta", true)
	shared := s.createReport(s.token, "Beta", true)

	names := func(token string) (names []string) {
		for _, report := range s.loadReports(token) {
			require.Nil(t, report.Definition)
			names = append(names, report.Name)
		}
		return names
	}
	require.Equal(t, []string{"Beta", "Zeta", "Alpha"}, names(author), "shared first, then by name")
	for _, token := range []string{other, viewer, s.token} {
		require.Equal(t, []string{"Beta", "Zeta"}, names(token))
		s.requireCall(http.StatusNotFound, token, "GET", reportPath(private), "")
		s.requireCall(http.StatusOK, token, "GET", reportPath(shared), "")
	}
	require.NotContains(t, s.requireCall(http.StatusOK, author, "GET", fmt.Sprintf("%s?idProject=%d", reportUrl, s.idProject), ""), `"definition"`)

	s.requireCall(http.StatusForbidden, viewer, "POST", reportUrl, s.createBody("x", "", simpleDefinition))
	s.requireCall(http.StatusForbidden, outsider, "POST", reportUrl, s.createBody("x", "", simpleDefinition))
	s.requireCall(http.StatusForbidden, outsider, "GET", fmt.Sprintf("%s?idProject=%d", reportUrl, s.idProject), "")
	s.requireCall(http.StatusNotFound, outsider, "GET", reportPath(shared), "")
	s.requireCall(http.StatusNotFound, s.token, "GET", reportUrl+"/999999", "")
	s.requireCall(http.StatusBadRequest, s.token, "GET", reportUrl+"/abc", "")
	s.requireCall(http.StatusBadRequest, s.token, "GET", reportUrl, "")
}

func TestReportStore_NamesAnAuthorOutsideTheProject(t *testing.T) {
	s := newReportSeed(t, "report-author-name")
	member := s.member("report-author-member")
	s.exec(`DELETE FROM projects.project_user WHERE id_project = $1 AND id_user = $2`, s.idProject, s.idAdmin)
	report := s.createReport(s.token, "By admin", true)
	require.NotEmpty(t, report.CreateByName)
	require.Equal(t, report.CreateByName, s.loadReports(member)[0].CreateByName)
	require.Equal(t, report.CreateByName, s.decode(s.requireCall(http.StatusOK, member, "GET", reportPath(report), "")).CreateByName)
}

func TestReportStore_LimitPerAuthor(t *testing.T) {
	s := newReportSeed(t, "report-limit")
	member := s.member("report-limit-member")
	s.exec(`INSERT INTO issues.report (id_project, name, definition, create_by) SELECT $1, 'r' || n, '{}', $2 FROM generate_series(1, 99) n`, s.idProject, s.idAdmin)
	s.createReport(s.token, "hundredth", false)
	s.requireCode(http.StatusUnprocessableEntity, "REPORT_LIMIT", s.token, "POST", reportUrl, s.createBody("one more", "", simpleDefinition))
	s.createReport(member, "of another author", false)
}

func TestReportStore_EditAndDelete(t *testing.T) {
	s := newReportSeed(t, "report-edit")
	author, other := s.member("report-edit-author"), s.member("report-edit-other")
	report := s.createReport(author, "Mine", false)

	edited := s.decode(s.requireCall(http.StatusOK, author, "PATCH", reportPath(report), `{"name":" Renamed "}`))
	require.Equal(t, "Renamed", edited.Name)
	require.JSONEq(t, simpleDefinition, string(edited.Definition))
	require.False(t, edited.IsShared)
	edited = s.decode(s.requireCall(http.StatusOK, author, "PATCH", reportPath(report), `{"definition":`+starterDefinition+`,"description":"d","isShared":true}`))
	require.Equal(t, "Renamed", edited.Name)
	require.Equal(t, "d", edited.Description)
	require.True(t, edited.IsShared)
	require.JSONEq(t, starterDefinition, string(edited.Definition))
	edited = s.decode(s.requireCall(http.StatusOK, author, "PATCH", reportPath(report), `{"description":""}`))
	require.Empty(t, edited.Description)

	for _, body := range []string{`{"name":""}`, `{"idProject":1}`, `{"definition":{"v":1}}`} {
		s.requireCode(http.StatusBadRequest, "REPORT_DEFINITION_INVALID", author, "PATCH", reportPath(report), body)
	}

	s.requireCall(http.StatusForbidden, other, "PATCH", reportPath(report), `{"name":"x"}`)
	s.requireCall(http.StatusForbidden, other, "DELETE", reportPath(report), "")

	// The owner manages a shared report and loses it by ending the sharing.
	s.requireCall(http.StatusOK, s.token, "PATCH", reportPath(report), `{"name":"By the owner"}`)
	s.requireCall(http.StatusOK, s.token, "PATCH", reportPath(report), `{"isShared":false}`)
	s.requireCall(http.StatusNotFound, s.token, "PATCH", reportPath(report), `{"isShared":true}`)
	s.requireCall(http.StatusNotFound, s.token, "DELETE", reportPath(report), "")
	require.Equal(t, "By the owner", s.decode(s.requireCall(http.StatusOK, author, "GET", reportPath(report), "")).Name)

	s.removeMember("report-edit-author@test.sk")
	s.requireCall(http.StatusNotFound, author, "GET", reportPath(report), "")
	s.requireCall(http.StatusNotFound, author, "PATCH", reportPath(report), `{"name":"x"}`)

	own := s.createReport(other, "Short lived", false)
	s.requireCall(http.StatusNoContent, other, "DELETE", reportPath(own), "")
	s.requireCall(http.StatusNotFound, other, "GET", reportPath(own), "")
}

func TestReportStore_EditOfAChangedReport(t *testing.T) {
	s := newReportSeed(t, "report-conflict")
	path := reportPath(s.createReport(s.token, "Weekly", true))
	opened := s.decode(s.requireCall(http.StatusOK, s.token, "GET", path, ""))
	since := func(report model.Report, fields string) string {
		return fmt.Sprintf(`{"updateAt":%q,%s}`, report.UpdateAt.Format(time.RFC3339Nano), fields)
	}

	newer := s.decode(s.requireCall(http.StatusOK, s.token, "PATCH", path, since(opened, `"definition":`+starterDefinition)))
	s.requireCode(http.StatusConflict, "REPORT_CHANGED", s.token, "PATCH", path, since(opened, `"definition":`+simpleDefinition))
	require.JSONEq(t, starterDefinition, string(s.decode(s.requireCall(http.StatusOK, s.token, "GET", path, "")).Definition))

	s.requireCall(http.StatusOK, s.token, "PATCH", path, since(newer, `"definition":`+simpleDefinition))
	s.requireCall(http.StatusOK, s.token, "PATCH", path, `{"name":"Renamed"}`)
	for _, updateAt := range []string{`"yesterday"`, `5`} {
		s.requireCode(http.StatusBadRequest, "REPORT_DEFINITION_INVALID", s.token, "PATCH", path, `{"name":"x","updateAt":`+updateAt+`}`)
	}
}

func TestReportMigration(t *testing.T) {
	s := newReportSeed(t, "report-migration")
	s.createReport(s.token, "Goes with the project", true)
	s.requireCall(http.StatusOK, s.token, "GET", fmt.Sprintf("%s?idProject=%d", reportUrl, s.idProject), "")
	s.exec(`DELETE FROM projects.project WHERE id_project = $1`, s.idProject)
	require.Zero(t, s.insert(`SELECT count(*) FROM issues.report WHERE id_project = $1`, s.idProject))

	db := openGooseDB(t)
	t.Cleanup(func() { require.NoError(t, goose.Up(db, ".")) })
	require.NoError(t, goose.DownTo(db, ".", migrationBeforeReport))
	var exists bool
	require.NoError(t, s.app.Pool.QueryRow(context.Background(), `SELECT to_regclass('issues.report') IS NOT NULL`).Scan(&exists))
	require.False(t, exists)
}

func TestReportQuery_ByReport(t *testing.T) {
	s := newReportSeed(t, "report-by-id")
	member := s.member("report-by-id-member")
	s.issue(seedIssue{createdAt: "2026-01-05"})
	s.issue(seedIssue{createdAt: "2026-02-05"})
	definition := `{"v":1,"filters":[{"id":"p","control":"dateRange","targets":{"issue":"createdAt"},"default":{"from":"2026-02-01"}}],"blocks":[` + queryBlock("a", "issue", "count", "") + `]}`
	report := s.decode(s.requireCall(http.StatusCreated, member, "POST", reportUrl, s.createBody("r", "", definition)))

	run := func(rest string) []string {
		raw := s.requireCall(http.StatusOK, member, "POST", reportUrl+"/query", fmt.Sprintf(`{"idReport":%d,"tz":"UTC"%s}`, report.IdReport, rest))
		var res model.ReportQueryRes
		require.NoError(t, json.Unmarshal([]byte(raw), &res))
		require.Equal(t, []model.ReportProject{{IdProject: s.idProject, Name: "report-by-id"}}, res.Meta.ProjectsIncluded)
		return flat(res.Results[0])
	}
	require.Equal(t, []string{"=1"}, run(""), "the stored definition")
	require.Equal(t, []string{"=2"}, run(`,"filterValues":{"p":null}`))
	require.Equal(t, []string{"=2"}, run(`,"definition":`+simpleDefinition))

	query := reportUrl + "/query"
	s.requireCall(http.StatusNotFound, s.token, "POST", query, fmt.Sprintf(`{"idReport":%d,"tz":"UTC"}`, report.IdReport))
	s.requireCall(http.StatusNotFound, s.token, "POST", query, `{"idReport":999999,"tz":"UTC"}`)
	s.requireCode(http.StatusBadRequest, "REPORT_DEFINITION_INVALID", member, "POST", query, fmt.Sprintf(`{"idReport":%d,"tz":"UTC","filterValues":{"x":null}}`, report.IdReport))
	s.requireCode(http.StatusBadRequest, "REPORT_DEFINITION_INVALID", member, "POST", query, fmt.Sprintf(`{"idReport":%d,"idProject":%d,"tz":"UTC"}`, report.IdReport, s.idProject))
	s.requireCode(http.StatusBadRequest, "REPORT_DEFINITION_INVALID", member, "POST", query, `{"idReport":"x","tz":"UTC"}`)
}
