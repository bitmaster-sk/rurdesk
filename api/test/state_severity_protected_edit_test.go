package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

// editing/reordering a protected (default) state/severity forks it into a
// project-local copy. The fork must (a) migrate the project's issues onto the new
// row so they are not orphaned on the now-unmapped shared row, and (b) keep the
// requested order_rank. Deleting a protected state must unassign (NULL) the
// project's issues rather than orphan them.

func itoa(v int64) string { return strconv.FormatInt(v, 10) }

func loadProjectStates(t *testing.T, app *issue.Application, token string, idProject int64) []model.State {
	res := Request(t, app, "GET", "/api/private/state", "", token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var all []model.State
	require.Nil(t, json.NewDecoder(res.Body).Decode(&all))
	out := make([]model.State, 0)
	for _, s := range all {
		if s.IdProject == idProject {
			out = append(out, s)
		}
	}
	return out
}

func loadProjectSeverities(t *testing.T, app *issue.Application, token string, idProject int64) []model.Severity {
	res := Request(t, app, "GET", "/api/private/severity", "", token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var all []model.Severity
	require.Nil(t, json.NewDecoder(res.Body).Decode(&all))
	out := make([]model.Severity, 0)
	for _, s := range all {
		if s.IdProject == idProject {
			out = append(out, s)
		}
	}
	return out
}

func idStateSet(states []model.State) map[int64]bool {
	set := make(map[int64]bool, len(states))
	for _, s := range states {
		set[s.IdState] = true
	}
	return set
}

func createIssueInState(t *testing.T, app *issue.Application, token string, idProject, idState int64) int64 {
	body, _ := json.Marshal(model.CreateIssueReq{
		IdProject:   idProject,
		IdState:     &idState,
		Title:       "bug25 issue",
		Description: "x",
	})
	res := Request(t, app, "POST", "/api/private/project/"+itoa(idProject)+"/issue", string(body), token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var created model.Issue
	require.Nil(t, json.NewDecoder(res.Body).Decode(&created))
	return created.IdIssuePublic
}

func createIssueInSeverity(t *testing.T, app *issue.Application, token string, idProject, idSeverity int64) int64 {
	body, _ := json.Marshal(model.CreateIssueReq{
		IdProject:   idProject,
		IdSeverity:  &idSeverity,
		Title:       "bug25 issue",
		Description: "x",
	})
	res := Request(t, app, "POST", "/api/private/project/"+itoa(idProject)+"/issue", string(body), token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var created model.Issue
	require.Nil(t, json.NewDecoder(res.Body).Decode(&created))
	return created.IdIssuePublic
}

func loadIssue(t *testing.T, app *issue.Application, token string, idProject, idIssuePublic int64) model.Issue {
	res := Request(t, app, "GET", "/api/private/project/"+itoa(idProject)+"/issue?limit=200", "", token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var page model.IssuesPageRes
	require.Nil(t, json.NewDecoder(res.Body).Decode(&page))
	for _, it := range page.Items {
		if it.IdIssuePublic == idIssuePublic {
			return *it
		}
	}
	t.Fatalf("issue %d not found in project %d", idIssuePublic, idProject)
	return model.Issue{}
}

func TestEditProtectedState_MigratesIssuesAndKeepsOrder(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	idProject := createProject(t, app, token, "bug25-state-edit")

	states := loadProjectStates(t, app, token, idProject)
	require.NotEmpty(t, states, "project should have seeded default states")
	orig := states[0]
	require.True(t, orig.Protected, "expected a protected default state")
	origRank := orig.OrderRank

	idIssuePublic := createIssueInState(t, app, token, idProject, orig.IdState)

	editBody, _ := json.Marshal(model.EditStateReq{
		IdState:   orig.IdState,
		IdProject: idProject,
		Name:      "Renamed",
		Start:     orig.Start,
		Final:     orig.Final,
		OrderRank: origRank,
	})
	res := Request(t, app, "PATCH", "/api/private/state/"+itoa(orig.IdState), string(editBody), token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var forked model.State
	require.Nil(t, json.NewDecoder(res.Body).Decode(&forked))
	require.NotEqual(t, orig.IdState, forked.IdState, "fork must produce a new id_state")

	issue := loadIssue(t, app, token, idProject, idIssuePublic)
	require.NotNil(t, issue.IdState, "issue must not be unassigned by an edit")
	require.Equal(t, forked.IdState, *issue.IdState, "issue must follow the fork")

	mapped := idStateSet(loadProjectStates(t, app, token, idProject))
	require.Contains(t, mapped, *issue.IdState, "issue's state must stay mapped to the project (not orphaned)")
	require.NotContains(t, mapped, orig.IdState, "old shared state must no longer be mapped")

	for _, s := range loadProjectStates(t, app, token, idProject) {
		if s.IdState == forked.IdState {
			require.Equal(t, origRank, s.OrderRank, "forked state must keep the original order_rank")
		}
	}
}

func TestDeleteProtectedState_UnassignsIssues(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	idProject := createProject(t, app, token, "bug25-state-delete")

	states := loadProjectStates(t, app, token, idProject)
	require.NotEmpty(t, states)
	target := states[0]
	require.True(t, target.Protected)

	idIssuePublic := createIssueInState(t, app, token, idProject, target.IdState)

	res := Request(t, app, "DELETE", "/api/private/state/"+itoa(target.IdState)+"/project/"+itoa(idProject)+"?migrateTo=null", "", token)
	require.Equal(t, http.StatusOK, res.StatusCode)

	issue := loadIssue(t, app, token, idProject, idIssuePublic)
	require.Nil(t, issue.IdState, "deleting the protected state must unassign the issue")

	mapped := idStateSet(loadProjectStates(t, app, token, idProject))
	require.NotContains(t, mapped, target.IdState, "deleted state must no longer be mapped")
}

func TestEditProtectedSeverity_MigratesIssues(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	idProject := createProject(t, app, token, "bug25-sev-edit")

	sevs := loadProjectSeverities(t, app, token, idProject)
	require.NotEmpty(t, sevs)
	orig := sevs[0]
	require.True(t, orig.Protected)

	idIssuePublic := createIssueInSeverity(t, app, token, idProject, orig.IdSeverity)

	editBody, _ := json.Marshal(model.EditSeverityReq{
		IdSeverity: orig.IdSeverity,
		IdProject:  idProject,
		Title:      "Renamed",
		Color:      orig.Color,
		OrderRank:  orig.OrderRank,
	})
	res := Request(t, app, "PATCH", "/api/private/severity/"+itoa(orig.IdSeverity), string(editBody), token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var forked model.Severity
	require.Nil(t, json.NewDecoder(res.Body).Decode(&forked))
	require.NotEqual(t, orig.IdSeverity, forked.IdSeverity)

	issue := loadIssue(t, app, token, idProject, idIssuePublic)
	require.NotNil(t, issue.IdSeverity)
	require.Equal(t, forked.IdSeverity, *issue.IdSeverity, "issue must follow the severity fork")
}

func editState(t *testing.T, app *issue.Application, token string, req model.EditStateReq) model.State {
	t.Helper()
	body, err := json.Marshal(req)
	require.NoError(t, err)
	res := Request(t, app, "PATCH", "/api/private/state/"+itoa(req.IdState), string(body), token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var state model.State
	require.NoError(t, json.NewDecoder(res.Body).Decode(&state))
	return state
}

func editSeverity(t *testing.T, app *issue.Application, token string, req model.EditSeverityReq) model.Severity {
	t.Helper()
	body, err := json.Marshal(req)
	require.NoError(t, err)
	res := Request(t, app, "PATCH", "/api/private/severity/"+itoa(req.IdSeverity), string(body), token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var severity model.Severity
	require.NoError(t, json.NewDecoder(res.Body).Decode(&severity))
	return severity
}

func loadProjectDefault(t *testing.T, app *issue.Application, idProject int64, column string) int64 {
	t.Helper()
	var idDefault int64
	require.NoError(t, app.Pool.QueryRow(context.Background(),
		`SELECT `+column+` FROM projects.project WHERE id_project = $1`, idProject).Scan(&idDefault))
	return idDefault
}

func loadMappedEventState(t *testing.T, app *issue.Application, idProject int64) int64 {
	t.Helper()
	var idState int64
	require.NoError(t, app.Pool.QueryRow(context.Background(),
		`SELECT id_state FROM projects.workflow_event_state_map WHERE id_project = $1 AND event = 'queued'`,
		idProject).Scan(&idState))
	return idState
}

func TestEditProtectedState_MovesProjectDefaultAndAgentMapping(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	idProject := createProject(t, app, token, "state-edit-references")
	idOtherProject := createProject(t, app, token, "state-edit-references-other")
	orig := loadProjectStates(t, app, token, idProject)[1]
	require.True(t, orig.Protected)
	for _, id := range []int64{idProject, idOtherProject} {
		res := Request(t, app, "PATCH", "/api/private/project",
			fmt.Sprintf(`{"idProject":%d,"name":"state-edit-references","idStateDefault":%d}`, id, orig.IdState), token)
		require.Equal(t, http.StatusOK, res.StatusCode)
		res = Request(t, app, "PUT", fmt.Sprintf("/api/private/project/%d/workflow-event-state-map", id),
			fmt.Sprintf(`{"mappings":[{"event":"queued","idState":%d}]}`, orig.IdState), token)
		require.Equal(t, http.StatusOK, res.StatusCode)
	}

	edited := editState(t, app, token, model.EditStateReq{
		IdState: orig.IdState, IdProject: idProject, Name: "Renamed", Start: true, Final: orig.Final, OrderRank: 3,
	})

	require.NotEqual(t, orig.IdState, edited.IdState)
	require.Equal(t, edited.IdState, loadProjectDefault(t, app, idProject, "id_state_default"))
	require.Equal(t, edited.IdState, loadMappedEventState(t, app, idProject))
	require.Equal(t, orig.IdState, loadProjectDefault(t, app, idOtherProject, "id_state_default"))
	require.Equal(t, orig.IdState, loadMappedEventState(t, app, idOtherProject))

	stored := loadProjectStates(t, app, token, idProject)[2]
	require.Equal(t, edited.IdState, stored.IdState)
	require.Equal(t, "Renamed", stored.Name)
	require.True(t, stored.Start)
	require.False(t, stored.Protected)
}

func TestEditProtectedSeverity_MovesProjectDefault(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	idProject := createProject(t, app, token, "severity-edit-default")
	idOtherProject := createProject(t, app, token, "severity-edit-default-other")
	orig := loadProjectSeverities(t, app, token, idProject)[1]
	require.True(t, orig.Protected)
	for _, id := range []int64{idProject, idOtherProject} {
		res := Request(t, app, "PATCH", "/api/private/project",
			fmt.Sprintf(`{"idProject":%d,"name":"severity-edit-default","idSeverityDefault":%d}`, id, orig.IdSeverity), token)
		require.Equal(t, http.StatusOK, res.StatusCode)
	}

	edited := editSeverity(t, app, token, model.EditSeverityReq{
		IdSeverity: orig.IdSeverity, IdProject: idProject, Title: "Renamed", Color: "#010203", OrderRank: 3,
	})

	require.NotEqual(t, orig.IdSeverity, edited.IdSeverity)
	require.Equal(t, edited.IdSeverity, loadProjectDefault(t, app, idProject, "id_severity_default"))
	require.Equal(t, orig.IdSeverity, loadProjectDefault(t, app, idOtherProject, "id_severity_default"))

	stored := loadProjectSeverities(t, app, token, idProject)[2]
	require.Equal(t, edited.IdSeverity, stored.IdSeverity)
	require.Equal(t, "Renamed", stored.Title)
	require.Equal(t, "#010203", stored.Color)
}
