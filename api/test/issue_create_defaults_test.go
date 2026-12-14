package test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

// A project can carry a default state, severity and issue type (project
// settings), but CreateIssue never read them: a request without those ids
// inserted NULL, and an issue without a state never appears on the board
// (the kanban skips tiles with idState == null). MCP clients that create an
// issue without state_id were the reported case. These tests pin the create
// contract: missing ids fall back to the project defaults, explicit ids win,
// and a project without defaults keeps today's NULL behaviour.

// seededRefIds returns the n-th state, severity and issue type of a freshly
// created project (creation seeds three of each), for tests that need two
// distinct, valid values per field.
func seededRefIds(t *testing.T, app *issue.Application, token string, idProject int64, n int) (int64, int64, int64) {
	t.Helper()
	states := loadProjectStates(t, app, token, idProject)
	severities := loadProjectSeverities(t, app, token, idProject)
	types := loadIssueTypes(t, app, token, idProject)
	require.Greater(t, len(states), n, "project must seed enough states")
	require.Greater(t, len(severities), n, "project must seed enough severities")
	require.Greater(t, len(types), n, "project must seed enough issue types")
	return states[n].IdState, severities[n].IdSeverity, types[n].IdIssueType
}

// setProjectDefaults patches all three defaults onto a project. The PATCH
// replaces every default with the payload's value, so all three are sent at
// once (nil would clear one).
func setProjectDefaults(t *testing.T, app *issue.Application, token, name string, idProject, idState, idSeverity, idIssueType int64) {
	t.Helper()
	body, err := json.Marshal(model.EditProjectReq{
		IdProject:          idProject,
		Name:               name,
		IdStateDefault:     &idState,
		IdSeverityDefault:  &idSeverity,
		IdIssueTypeDefault: &idIssueType,
	})
	require.Nil(t, err)
	res := Request(t, app, "PATCH", "/api/private/project", string(body), token)
	require.Equal(t, http.StatusOK, res.StatusCode)
}

// requireRefs asserts the issue carries exactly the given state, severity and
// issue type (present, not null, equal).
func requireRefs(t *testing.T, issue model.Issue, idState, idSeverity, idIssueType int64) {
	t.Helper()
	require.NotNil(t, issue.IdState)
	require.Equal(t, idState, *issue.IdState)
	require.NotNil(t, issue.IdSeverity)
	require.Equal(t, idSeverity, *issue.IdSeverity)
	require.NotNil(t, issue.IdIssueType)
	require.Equal(t, idIssueType, *issue.IdIssueType)
}

func TestCreateIssue_TakesProjectDefaults(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	const name = "cid-defaults"
	idProject := createProject(t, app, token, name)

	idState, idSeverity, idIssueType := seededRefIds(t, app, token, idProject, 0)
	setProjectDefaults(t, app, token, name, idProject, idState, idSeverity, idIssueType)

	// only title and description — no state, severity or issue type in the payload
	res := createIssueRaw(t, app, token, idProject,
		`{"title":"takes defaults","description":"x"}`)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var created model.Issue
	require.Nil(t, json.NewDecoder(res.Body).Decode(&created))
	requireRefs(t, created, idState, idSeverity, idIssueType)

	// the stored issue carries the defaults, not just the create response
	res = Request(t, app, "GET",
		"/api/private/project/"+itoa(idProject)+"/issue/"+itoa(created.IdIssuePublic), "", token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var loaded model.Issue
	require.Nil(t, json.NewDecoder(res.Body).Decode(&loaded))
	requireRefs(t, loaded, idState, idSeverity, idIssueType)
}

func TestCreateIssue_ExplicitValuesWin(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	const name = "cid-explicit"
	idProject := createProject(t, app, token, name)

	defState, defSeverity, defType := seededRefIds(t, app, token, idProject, 0)
	setProjectDefaults(t, app, token, name, idProject, defState, defSeverity, defType)

	explicitState, explicitSeverity, explicitType := seededRefIds(t, app, token, idProject, 1)
	require.NotEqual(t, defState, explicitState)
	require.NotEqual(t, defSeverity, explicitSeverity)
	require.NotEqual(t, defType, explicitType)

	res := createIssueRaw(t, app, token, idProject, `{"title":"explicit wins","description":"x",`+
		`"idState":`+itoa(explicitState)+`,"idSeverity":`+itoa(explicitSeverity)+`,"idIssueType":`+itoa(explicitType)+`}`)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var created model.Issue
	require.Nil(t, json.NewDecoder(res.Body).Decode(&created))
	requireRefs(t, created, explicitState, explicitSeverity, explicitType)
}

func TestCreateIssue_PartialDefaults(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	const name = "cid-partial"
	idProject := createProject(t, app, token, name)

	defState, defSeverity, defType := seededRefIds(t, app, token, idProject, 0)
	setProjectDefaults(t, app, token, name, idProject, defState, defSeverity, defType)

	_, sentSeverity, _ := seededRefIds(t, app, token, idProject, 1)
	require.NotEqual(t, defSeverity, sentSeverity)

	// only the severity is sent: state and type must come from the project,
	// the sent severity must not be overwritten by the default
	res := createIssueRaw(t, app, token, idProject,
		`{"title":"partial defaults","description":"x","idSeverity":`+itoa(sentSeverity)+`}`)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var created model.Issue
	require.Nil(t, json.NewDecoder(res.Body).Decode(&created))
	requireRefs(t, created, defState, sentSeverity, defType)
}

func TestCreateIssue_ProjectWithoutDefaults(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	idProject := createProject(t, app, token, "cid-no-defaults")

	// no defaults configured: behaviour must not change — ids stay null
	res := createIssueRaw(t, app, token, idProject,
		`{"title":"no defaults","description":"x"}`)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var created model.Issue
	require.Nil(t, json.NewDecoder(res.Body).Decode(&created))
	require.Nil(t, created.IdState)
	require.Nil(t, created.IdSeverity)
	require.Nil(t, created.IdIssueType)
}
