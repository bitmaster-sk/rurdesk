package test

import (
	"context"
	"fmt"
	"net/url"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestGetIssues_FilterParams(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	ctx := context.Background()
	idProject := createProject(t, app, token, "filter-params")
	tag := createTag(t, app, token, idProject, "bug")
	memberToken(t, app, token, idProject, "filter-params@test.sk")
	idMember := idOfUser(t, app, token, "filter-params@test.sk")

	full := createIssueWithTags(t, app, token, idProject, "full", []int64{tag.IdTag})
	other := createIssueWithTags(t, app, token, idProject, "other", nil)
	bare := createIssueWithTags(t, app, token, idProject, "bare", nil)

	scan := func(query string, args ...any) (id int64) {
		require.NoError(t, app.Pool.QueryRow(ctx, query, args...).Scan(&id))
		return id
	}
	exec := func(query string, args ...any) {
		_, err := app.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	state := func(isFinal bool) int64 {
		return scan(`SELECT s.id_state FROM issues.state s JOIN projects.project_issue_state p USING (id_state)
			WHERE p.id_project = $1 AND s.final = $2 ORDER BY 1 LIMIT 1`, idProject, isFinal)
	}
	severities := `SELECT id_severity FROM projects.project_issue_severity WHERE id_project = $1 ORDER BY 1 LIMIT 1 OFFSET $2`
	insertType := `INSERT INTO issues.issue_type (id_project, name) VALUES ($1, $2) RETURNING id_issue_type`
	insertSprint := `INSERT INTO issues.sprint (id_project, name, start_at, end_at, state) VALUES ($1, $2, now(), now() + interval '7 days', 'planned') RETURNING id_sprint`
	idOpen, idFinal := state(false), state(true)
	idSeverity, idSeverityOther := scan(severities, idProject, 0), scan(severities, idProject, 1)
	idType, idTypeOther := scan(insertType, idProject, "param-a"), scan(insertType, idProject, "param-b")
	idSprint, idSprintOther := scan(insertSprint, idProject, "A"), scan(insertSprint, idProject, "B")
	memberToken(t, app, token, idProject, "filter-params-other@test.sk")
	idOtherMember := idOfUser(t, app, token, "filter-params-other@test.sk")

	update := `UPDATE issues.issue SET id_state = $2, id_severity = $3, id_issue_type = $4, id_sprint = $5, assigned_to = $6,
		create_at = $7::text::timestamp, update_at = $7::text::timestamp, scheduled_at = $8::text::timestamp WHERE id_issue = $1`
	exec(update, full.IdIssue, idFinal, idSeverity, idType, idSprint, idMember, "2026-01-10 12:00", "2026-01-10 12:00")
	exec(update, other.IdIssue, idOpen, idSeverityOther, idTypeOther, idSprintOther, idOtherMember, "2026-02-10 12:00", "2026-02-10 12:00")
	exec(update, bare.IdIssue, nil, nil, nil, nil, nil, "2026-03-10 12:00", nil)
	exec(`UPDATE issues.issue SET create_at = now() AT TIME ZONE 'utc' WHERE id_issue = $1`, bare.IdIssue)

	all := []string{"full", "other", "bare"}
	cases := []struct {
		query string
		want  []string
	}{
		{"", all},
		{fmt.Sprintf("idsState=%d", idFinal), []string{"full"}},
		{fmt.Sprintf("idsState=%d&stateUnset=true", idFinal), []string{"full", "bare"}},
		{"stateUnset=true", all},
		{fmt.Sprintf("idsSeverity=%d", idSeverity), []string{"full"}},
		{fmt.Sprintf("idsSeverity=%d&severityUnset=true", idSeverity), []string{"full", "bare"}},
		{"severityUnset=true", all},
		{fmt.Sprintf("idsIssueType=%d", idType), []string{"full"}},
		{fmt.Sprintf("idsIssueType=%d&issueTypeUnset=true", idType), []string{"full", "bare"}},
		{"issueTypeUnset=true", all},
		{fmt.Sprintf("idsAssignedTo=%d", idMember), []string{"full"}},
		{fmt.Sprintf("idsAssignedTo=%d&assignedToUnset=true", idMember), []string{"full", "bare"}},
		{"assignedToUnset=true", all},
		{"assignedToNull=true", []string{"bare"}},
		{fmt.Sprintf("idsAssignedTo=%d&assignedToUnset=true&assignedToNull=true", idMember), []string{"bare"}},
		{fmt.Sprintf("idsAssignedTo=%d&assignedToNull=true", idMember), []string{}},
		{fmt.Sprintf("idsTag=%d", tag.IdTag), []string{"full"}},
		{fmt.Sprintf("idsTag=%d&tagUnset=true", tag.IdTag), all},
		{"tagUnset=true", all},
		{fmt.Sprintf("idSprint=%d", idSprint), []string{"full"}},
		{"sprintUnset=true", []string{"bare"}},
		{fmt.Sprintf("idSprint=%d&sprintUnset=true", idSprint), []string{"bare"}},
		{fmt.Sprintf("idsIssuePublic=%d,%d", full.IdIssuePublic, bare.IdIssuePublic), []string{"full", "bare"}},
		{"idsState=abc", all},
		{"excludeFinalStates=true", []string{"other", "bare"}},
		{"scheduledAtUnset=true", []string{"bare"}},
		{"scheduledAtFrom=2026-02-01T00:00:00Z", []string{"other"}},
		{"scheduledAtTo=2026-01-10T12:00:00Z", []string{"full"}},
		{"createAtFrom=2026-01-10T12:00:00Z&createAtTo=2026-02-10T12:00:00Z", []string{"full", "other"}},
		{"createAtWithin=1h", []string{"bare"}},
		{"createAtWithin=1h&createAtFrom=2020-01-01T00:00:00Z", []string{"bare"}},
		{"createAtWithin=1h&createAtTo=2026-02-10T12:00:00Z", []string{}},
		{"updateAtFrom=2026-02-01T00:00:00Z&updateAtTo=2026-02-28T00:00:00Z", []string{"other"}},
		{"title=" + url.QueryEscape("ULL"), []string{"full"}},
		{"search=bare", []string{"bare"}},
		{fmt.Sprintf("idsState=%d,%d&idsAssignedTo=%d&excludeFinalStates=true", idOpen, idFinal, idOtherMember), []string{"other"}},
	}
	for _, tc := range cases {
		t.Run(tc.query, func(t *testing.T) {
			for _, mode := range []string{"", "&limit=2"} {
				titles := []string{}
				cursor := ""
				for {
					page := loadIssuesPage(t, app, token, fmt.Sprintf("/api/private/project/%d/issue?%s%s%s", idProject, tc.query, mode, cursor))
					require.Equal(t, len(tc.want), page.Total)
					for _, found := range page.Items {
						titles = append(titles, found.Title)
					}
					if page.NextCursor == nil {
						break
					}
					cursor = "&cursor=" + url.QueryEscape(*page.NextCursor)
				}
				require.ElementsMatch(t, tc.want, titles, mode)
			}
		})
	}
}
