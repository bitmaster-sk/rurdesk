package test

import (
	"context"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

func TestLoadIssues_FilterSets(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	ctx := context.Background()
	idProject := createProject(t, app, token, "report-filter")
	bug := createTag(t, app, token, idProject, "bug")
	api := createTag(t, app, token, idProject, "api")
	memberToken(t, app, token, idProject, "report-filter@test.sk")
	idMember := idOfUser(t, app, token, "report-filter@test.sk")

	both := createIssueWithTags(t, app, token, idProject, "both", []int64{bug.IdTag, api.IdTag})
	onlyBug := createIssueWithTags(t, app, token, idProject, "bug", []int64{bug.IdTag})
	untagged := createIssueWithTags(t, app, token, idProject, "untagged", nil)

	var idFinal, idSprintA, idSprintB int64
	require.NoError(t, app.Pool.QueryRow(ctx, `
		SELECT s.id_state FROM issues.state s JOIN projects.project_issue_state p USING (id_state)
		WHERE p.id_project = $1 AND s.final LIMIT 1`, idProject).Scan(&idFinal))
	insertSprint := `INSERT INTO issues.sprint (id_project, name, start_at, end_at, state)
		VALUES ($1, $2, now(), now() + interval '7 days', 'planned') RETURNING id_sprint`
	require.NoError(t, app.Pool.QueryRow(ctx, insertSprint, idProject, "A").Scan(&idSprintA))
	require.NoError(t, app.Pool.QueryRow(ctx, insertSprint, idProject, "B").Scan(&idSprintB))
	exec := func(query string, args ...any) {
		_, err := app.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	exec(`UPDATE issues.issue iss SET
			id_state = (SELECT p.id_state FROM projects.project_issue_state p JOIN issues.state s USING (id_state) WHERE p.id_project = iss.id_project AND NOT s.final LIMIT 1),
			id_severity = (SELECT p.id_severity FROM projects.project_issue_severity p WHERE p.id_project = iss.id_project LIMIT 1),
			id_issue_type = (SELECT ity.id_issue_type FROM issues.issue_type ity WHERE ity.id_project = iss.id_project LIMIT 1)
		WHERE iss.id_project = $1`, idProject)
	exec(`UPDATE issues.issue SET id_state = $2, id_sprint = $3, create_by = $4 WHERE id_issue = $1`, both.IdIssue, idFinal, idSprintA, idMember)
	exec(`UPDATE issues.issue SET id_severity = NULL, id_sprint = $2 WHERE id_issue = $1`, onlyBug.IdIssue, idSprintB)
	exec(`UPDATE issues.issue SET id_state = NULL, id_issue_type = NULL, id_sprint = NULL WHERE id_issue = $1`, untagged.IdIssue)

	isFinal := true
	cases := []struct {
		name   string
		filter model.LoadIssuesFilter
		want   []int64
	}{
		{"no condition", model.LoadIssuesFilter{}, []int64{both.IdIssue, onlyBug.IdIssue, untagged.IdIssue}},
		{"author", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldAuthor, Ids: []int64{idMember}}}}, []int64{both.IdIssue}},
		{"only final states", model.LoadIssuesFilter{IsFinal: &isFinal}, []int64{both.IdIssue}},
		{"severity null", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldSeverity, HasNull: true}}}, []int64{onlyBug.IdIssue}},
		{"issue type null", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldIssueType, HasNull: true}}}, []int64{untagged.IdIssue}},
		{"state null", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldState, HasNull: true}}}, []int64{untagged.IdIssue}},
		{"several sprints", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldSprint, Ids: []int64{idSprintA, idSprintB}}}}, []int64{both.IdIssue, onlyBug.IdIssue}},
		{"sprint or none", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldSprint, Ids: []int64{idSprintA}, HasNull: true}}}, []int64{both.IdIssue, untagged.IdIssue}},
		{"one tag condition", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldTag, Ids: []int64{bug.IdTag}}}}, []int64{both.IdIssue, onlyBug.IdIssue}},
		{"both tag conditions", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldTag, Ids: []int64{bug.IdTag}}, {Field: constants.IssueFieldTag, Ids: []int64{api.IdTag}}}}, []int64{both.IdIssue}},
		{"untagged", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldTag, HasNull: true}}}, []int64{untagged.IdIssue}},
		{"tag or untagged", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldTag, Ids: []int64{api.IdTag}, HasNull: true}}}, []int64{both.IdIssue, untagged.IdIssue}},
		{"disjoint sprints", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldSprint, Ids: []int64{idSprintA}, HasNull: true}, {Field: constants.IssueFieldSprint, Ids: []int64{idSprintB}, HasNull: true}}}, []int64{untagged.IdIssue}},
		{"empty set", model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: constants.IssueFieldSeverity}}}, []int64{}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			tc.filter.IdProject = idProject
			issues, err := injector.GetIssueRepository().LoadIssues(ctx, &tc.filter)
			require.NoError(t, err)
			got := []int64{}
			for _, found := range issues {
				got = append(got, found.IdIssue)
			}
			require.ElementsMatch(t, tc.want, got)
		})
	}
}

func TestLoadIssues_UnknownFilterField(t *testing.T) {
	Setup(t)
	_, err := injector.GetIssueRepository().LoadIssues(context.Background(), &model.LoadIssuesFilter{Sets: []model.FilterSet{{Field: "color"}}})
	require.ErrorContains(t, err, "color")
}
