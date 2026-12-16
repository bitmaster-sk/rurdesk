package test

import (
	"encoding/json"
	"io"
	"net/http"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

// The MCP create_issue tool fills an omitted state_id, severity_id or
// issue_type_id from the project's configured defaults, so an agent that
// forgets state_id still creates an issue that shows up on the board (the
// kanban skips idState == null). REST must NOT do this: NULL is a valid
// value there, the issue filter has an OR id_state IS NULL branch and the UI
// deliberately creates stateless issues. These tests drive the real MCP
// transport end to end and pin both sides: the tool fills the defaults, and
// the REST create underneath keeps inserting NULL.

// mcpCreateFixture drives the MCP server over the streamable-HTTP transport
// the way an agent client does.
type mcpCreateFixture struct {
	app     *issue.Application
	token   string
	session string
}

func newMcpCreateFixture(t *testing.T) *mcpCreateFixture {
	app := Setup(t)
	token := Token(t, app)
	return &mcpCreateFixture{
		app:     app,
		token:   token,
		session: mcpInitializeSession(t, app, token),
	}
}

func mcpInitializeSession(t *testing.T, app *issue.Application, token string) string {
	body := `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{` +
		`"protocolVersion":"2024-11-05","capabilities":{},` +
		`"clientInfo":{"name":"integration-test","version":"1.0.0"}}}`
	res := RequestWithHeaders(t, app, "POST", "/mcp/http", body, map[string]string{
		"Content-Type":  "application/json",
		"Accept":        "application/json, text/event-stream",
		"Authorization": "Bearer " + token,
	})
	require.Equal(t, http.StatusOK, res.StatusCode, readBody(t, res))
	session := res.Header.Get("Mcp-Session-Id")
	require.NotEmpty(t, session)
	return session
}

// callCreateIssue invokes the create_issue tool and returns its decoded issue
// payload; an error result fails the test.
func (f *mcpCreateFixture) callCreateIssue(t *testing.T, arguments map[string]any) model.Issue {
	payload, err := json.Marshal(map[string]any{
		"jsonrpc": "2.0", "id": 2, "method": "tools/call",
		"params": map[string]any{"name": "create_issue", "arguments": arguments},
	})
	require.Nil(t, err)
	res := RequestWithHeaders(t, f.app, "POST", "/mcp/http", string(payload), map[string]string{
		"Content-Type":   "application/json",
		"Accept":         "application/json, text/event-stream",
		"Authorization":  "Bearer " + f.token,
		"Mcp-Session-Id": f.session,
	})
	require.Equal(t, http.StatusOK, res.StatusCode)
	raw, err := io.ReadAll(res.Body)
	require.Nil(t, err)
	var out mcpToolResult
	require.Nil(t, json.Unmarshal(raw, &out))
	require.Nil(t, out.Error)
	require.Len(t, out.Result.Content, 1)
	require.False(t, out.Result.IsError, out.Result.Content[0].Text)
	var created model.Issue
	require.Nil(t, json.Unmarshal([]byte(out.Result.Content[0].Text), &created))
	return created
}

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

func TestMcpCreateIssue_TakesProjectDefaults(t *testing.T) {
	f := newMcpCreateFixture(t)
	const name = "mcp-cid-defaults"
	idProject := createProject(t, f.app, f.token, name)
	idState, idSeverity, idIssueType := seededRefIds(t, f.app, f.token, idProject, 0)
	setProjectDefaults(t, f.app, f.token, name, idProject, idState, idSeverity, idIssueType)

	// only the required fields — no state, severity or issue type
	created := f.callCreateIssue(t, map[string]any{
		"project_id": idProject, "title": "from mcp without refs", "description": "x",
	})
	requireRefs(t, created, idState, idSeverity, idIssueType)

	// the stored issue carries the defaults, not just the create response
	res := Request(t, f.app, "GET",
		"/api/private/project/"+itoa(idProject)+"/issue/"+itoa(created.IdIssuePublic), "", f.token)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var loaded model.Issue
	require.Nil(t, json.NewDecoder(res.Body).Decode(&loaded))
	requireRefs(t, loaded, idState, idSeverity, idIssueType)
}

func TestMcpCreateIssue_ExplicitValuesWin(t *testing.T) {
	f := newMcpCreateFixture(t)
	const name = "mcp-cid-explicit"
	idProject := createProject(t, f.app, f.token, name)
	defState, defSeverity, defType := seededRefIds(t, f.app, f.token, idProject, 0)
	setProjectDefaults(t, f.app, f.token, name, idProject, defState, defSeverity, defType)

	explicitState, explicitSeverity, explicitType := seededRefIds(t, f.app, f.token, idProject, 1)
	require.NotEqual(t, defState, explicitState)
	require.NotEqual(t, defSeverity, explicitSeverity)
	require.NotEqual(t, defType, explicitType)

	created := f.callCreateIssue(t, map[string]any{
		"project_id": idProject, "title": "explicit ids win", "description": "x",
		"state_id": explicitState, "severity_id": explicitSeverity, "issue_type_id": explicitType,
	})
	requireRefs(t, created, explicitState, explicitSeverity, explicitType)
}

func TestMcpCreateIssue_PartialDefaults(t *testing.T) {
	f := newMcpCreateFixture(t)
	const name = "mcp-cid-partial"
	idProject := createProject(t, f.app, f.token, name)
	defState, defSeverity, defType := seededRefIds(t, f.app, f.token, idProject, 0)
	setProjectDefaults(t, f.app, f.token, name, idProject, defState, defSeverity, defType)

	_, sentSeverity, _ := seededRefIds(t, f.app, f.token, idProject, 1)
	require.NotEqual(t, defSeverity, sentSeverity)

	// only the severity is sent: state and type must come from the project,
	// the sent severity must not be overwritten by the default
	created := f.callCreateIssue(t, map[string]any{
		"project_id": idProject, "title": "partial refs", "description": "x", "severity_id": sentSeverity,
	})
	requireRefs(t, created, defState, sentSeverity, defType)
}

func TestMcpCreateIssue_ProjectWithoutDefaults(t *testing.T) {
	f := newMcpCreateFixture(t)
	idProject := createProject(t, f.app, f.token, "mcp-cid-no-defaults")

	// no defaults configured: the issue is still created, the fields stay
	// empty, and the tool reports no error
	created := f.callCreateIssue(t, map[string]any{
		"project_id": idProject, "title": "no defaults configured", "description": "x",
	})
	require.Nil(t, created.IdState)
	require.Nil(t, created.IdSeverity)
	require.Nil(t, created.IdIssueType)
}

func TestMcpCreateIssue_RestCreateKeepsNullRefs(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	const name = "mcp-cid-rest-unchanged"
	idProject := createProject(t, app, token, name)
	idState, idSeverity, idIssueType := seededRefIds(t, app, token, idProject, 0)
	setProjectDefaults(t, app, token, name, idProject, idState, idSeverity, idIssueType)

	// REST regression: even in a project with defaults, a create without the
	// ids keeps them NULL — only the MCP layer fills the defaults
	res := createIssueRaw(t, app, token, idProject,
		`{"title":"rest keeps null","description":"x"}`)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var created model.Issue
	require.Nil(t, json.NewDecoder(res.Body).Decode(&created))
	require.Nil(t, created.IdState)
	require.Nil(t, created.IdSeverity)
	require.Nil(t, created.IdIssueType)
}
