package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

func (s *reportSeed) options(token, target, controls string) map[string][]model.ReportFilterOption {
	s.t.Helper()
	raw := s.requireCall(http.StatusOK, token, "POST", reportUrl+"/filter-options", fmt.Sprintf(`{%s,"controls":%s}`, target, controls))
	var options map[string][]model.ReportFilterOption
	require.NoError(s.t, json.Unmarshal([]byte(raw), &options))
	return options
}

func optionNames(options []model.ReportFilterOption) []string {
	names := []string{}
	for _, option := range options {
		names = append(names, option.Name)
	}
	return names
}

func TestReportFilterOptions_Dictionaries(t *testing.T) {
	s := newReportSeed(t, "report-options-a")
	other := createProject(t, s.app, s.token, "report-options-b")
	for _, project := range []int64{s.idProject, other} {
		s.exec(`DELETE FROM projects.project_issue_state WHERE id_project = $1`, project)
		s.exec(`DELETE FROM projects.project_issue_severity WHERE id_project = $1`, project)
	}
	zulu, alpha := s.state(s.idProject, "Zulu", false), s.state(s.idProject, "Alpha", false)
	s.exec(`UPDATE projects.project_issue_state SET order_rank = CASE id_state WHEN $1 THEN 1 ELSE 2 END WHERE id_state IN ($1, $2)`, zulu, alpha)
	s.state(other, "ALPHA", false)
	s.state(other, "Extra", false)
	s.severity(s.idProject, "Grave", "#ff0000")
	s.severity(other, "grave", "#00ff00")
	s.tag(s.idProject, "ui")

	project := fmt.Sprintf(`"idProject":%d`, s.idProject)
	options := s.options(s.token, project, `["states","severities","tags"]`)
	require.Len(t, options, 3, "only what was asked for")
	require.Equal(t, []string{"Zulu", "Alpha"}, optionNames(options["states"]))
	require.Equal(t, []model.ReportFilterOption{{Name: "Grave", Color: "#ff0000"}}, options["severities"])
	require.Equal(t, []string{"ui"}, optionNames(options["tags"]))

	scope := fmt.Sprintf(`"scope":{"projects":[%d,%d]}`, s.idProject, other)
	options = s.options(s.token, scope, `["states","severities","projects","issueTypes"]`)
	require.Equal(t, []string{"Zulu", "Alpha", "Extra"}, optionNames(options["states"]))
	require.Equal(t, []model.ReportFilterOption{{Name: "Grave", Color: "#ff0000"}}, options["severities"])
	require.ElementsMatch(t, []model.ReportFilterOption{{IdProject: s.idProject, Name: "report-options-a"}, {IdProject: other, Name: "report-options-b"}}, options["projects"])
	require.NotEmpty(t, options["issueTypes"])

	outsider := createUserAsAdmin(t, s.app, s.token, `{"name":"out","email":"report-options-out@test.sk","password":"secret1"}`)
	url := reportUrl + "/filter-options"
	s.requireCall(http.StatusForbidden, outsider, "POST", url, `{`+project+`,"controls":["states"]}`)
	empty := s.options(outsider, scope, `["states","users","projects"]`)
	for _, control := range []string{"states", "users", "projects"} {
		require.NotNil(t, empty[control])
		require.Empty(t, empty[control])
	}

	private := s.createReport(s.token, "private", false)
	require.Equal(t, []string{"Zulu", "Alpha"}, optionNames(s.options(s.token, fmt.Sprintf(`"idReport":%d`, private.IdReport), `["states"]`)["states"]))
	s.requireCall(http.StatusNotFound, outsider, "POST", url, fmt.Sprintf(`{"idReport":%d,"controls":["states"]}`, private.IdReport))
	for _, body := range []string{`,"controls":[]`, ``, `,"controls":["sprints"]`, `,"controls":["dateRange"]`, `,"controls":["states"],"tz":"UTC"`} {
		s.requireCode(http.StatusBadRequest, "REPORT_DEFINITION_INVALID", s.token, "POST", url, `{`+project+body+`}`)
	}
}

func TestReportFilterOptions_People(t *testing.T) {
	s := newReportSeed(t, "report-people")
	var adminName string
	require.NoError(t, s.app.Pool.QueryRow(context.Background(), `SELECT name FROM users.user WHERE id_user = $1`, s.idAdmin).Scan(&adminName))
	t.Cleanup(func() { s.exec(`UPDATE users.user SET name = $2 WHERE id_user = $1`, s.idAdmin, adminName) })
	s.exec(`UPDATE users.user SET name = 'Zoe admin' WHERE id_user = $1`, s.idAdmin)
	member := s.member("report-people-member")
	s.exec(`DELETE FROM projects.project_user WHERE id_project = $1 AND id_user = $2`, s.idProject, s.idAdmin)
	assigned, tracking := s.user("Bea assigned"), s.user("adam tracking")
	s.user("Nobody here")
	task := s.issue(seedIssue{idAssignee: assigned})
	s.issue(seedIssue{idAssignee: assigned})
	s.track(task, tracking, 60, "")

	options := s.options(member, fmt.Sprintf(`"idProject":%d`, s.idProject), `["users"]`)["users"]
	require.Equal(t, []model.ReportFilterOption{
		{IdUser: tracking, Name: "adam tracking"},
		{IdUser: assigned, Name: "Bea assigned"},
		{IdUser: idOfUser(t, s.app, s.token, "report-people-member@test.sk"), Name: "report-people-member@test.sk"},
		{IdUser: s.idAdmin, Name: "Zoe admin"},
	}, options)
}

func TestReportFilterOptions_SlowReadMeansBusy(t *testing.T) {
	s := newReportSeed(t, "report-options-slow")
	limits := relaxedLimits
	limits.BlockTimeout = 200 * time.Millisecond
	s.lock("issues.tag")
	body := fmt.Sprintf(`{"idProject":%d,"controls":["tags"]}`, s.idProject)
	_, err := s.service(s.app.Pool, limits).LoadFilterOptions(context.Background(), s.idAdmin, []byte(body))
	requireBusy(t, err)
}
