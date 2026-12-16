package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	mcpgo "github.com/mark3labs/mcp-go/mcp"
	mcpsdk "github.com/mark3labs/mcp-go/server"
)

func registerIssueTools(server *mcpsdk.MCPServer, dispatcher *Dispatcher, stage string) {
	server.AddTool(
		mcpgo.NewTool("list_issues",
			mcpgo.WithDescription("List issues in a project with optional filters"),
			mcpgo.WithNumber("project_id", mcpgo.Required(), mcpgo.Description("Project ID")),
			mcpgo.WithString("title_search", mcpgo.Description("Filter by title substring (ILIKE)")),
			mcpgo.WithArray("state_ids", mcpgo.Description("Filter by state IDs"), mcpgo.WithNumberItems()),
			mcpgo.WithArray("severity_ids", mcpgo.Description("Filter by severity IDs"), mcpgo.WithNumberItems()),
			mcpgo.WithArray("issue_type_ids", mcpgo.Description("Filter by issue type IDs"), mcpgo.WithNumberItems()),
			mcpgo.WithBoolean("issue_type_unset", mcpgo.Description("Also include issues with no type set (widens issue_type_ids)")),
			mcpgo.WithArray("assigned_to_ids", mcpgo.Description("Filter by assigned user IDs"), mcpgo.WithNumberItems()),
			mcpgo.WithArray("tag_ids", mcpgo.Description("Filter by tag IDs from list_tags; an issue matches when it has at least one of them"), mcpgo.WithNumberItems()),
			mcpgo.WithBoolean("tag_unset", mcpgo.Description("Also include issues with no tags (widens tag_ids)")),
			mcpgo.WithBoolean("exclude_final_states", mcpgo.Description("Exclude issues in final/terminal states")),
			mcpgo.WithString("updated_within", mcpgo.Description(`Only issues updated within this rolling window, e.g. "2h", "30d", "1d8h6m". Units: d (24h), h, m, s. Not calendar-aligned. Prefer this over computing dates yourself.`)),
			mcpgo.WithString("created_within", mcpgo.Description(`Only issues created within this rolling window, same format as updated_within`)),
			mcpgo.WithNumber("limit", mcpgo.Description("Max results (default 50, max 200)")),
			mcpgo.WithNumber("offset", mcpgo.Description("Skip N results")),
			mcpgo.WithReadOnlyHintAnnotation(true),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleListIssues(ctx, req, dispatcher)
		},
	)
	server.AddTool(
		mcpgo.NewTool("search_issues",
			mcpgo.WithDescription("Full-text search across issue titles and descriptions"),
			mcpgo.WithNumber("project_id", mcpgo.Required(), mcpgo.Description("Project ID")),
			mcpgo.WithString("query", mcpgo.Required(), mcpgo.Description("Search query")),
			mcpgo.WithNumber("limit", mcpgo.Description("Max results (default 20, max 100)")),
			mcpgo.WithReadOnlyHintAnnotation(true),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleSearchIssues(ctx, req, dispatcher)
		},
	)
	server.AddTool(
		mcpgo.NewTool("get_my_issues",
			mcpgo.WithDescription("List non-final issues assigned to the caller (the agent's current workload)"),
			mcpgo.WithNumber("project_id", mcpgo.Description("Optional project filter")),
			mcpgo.WithNumber("limit", mcpgo.Description("Max results (default 50, max 200)")),
			mcpgo.WithNumber("offset", mcpgo.Description("Skip N results")),
			mcpgo.WithReadOnlyHintAnnotation(true),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleGetMyIssues(ctx, req, dispatcher)
		},
	)
	server.AddTool(
		mcpgo.NewTool("get_issue",
			mcpgo.WithDescription("Get a single issue by its public ID"),
			mcpgo.WithNumber("project_id", mcpgo.Required(), mcpgo.Description("Project ID")),
			mcpgo.WithNumber("issue_id", mcpgo.Required(), mcpgo.Description("Public issue ID (idIssuePublic)")),
			mcpgo.WithReadOnlyHintAnnotation(true),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleGetIssue(ctx, req, dispatcher)
		},
	)
	if !allowsWrite(stage) {
		return
	}
	server.AddTool(
		mcpgo.NewTool("create_issue",
			mcpgo.WithDescription("Create a new issue in a project. Set state_id, severity_id and issue_type_id: an issue without a state is not shown on the board. Take the ids from get_project_context. An omitted field falls back to the project's default; without a default it stays empty."),
			mcpgo.WithNumber("project_id", mcpgo.Required(), mcpgo.Description("Project ID")),
			mcpgo.WithString("title", mcpgo.Required(), mcpgo.Description("Issue title (max 100 chars)")),
			mcpgo.WithString("description", mcpgo.Description("Issue description, Markdown."+taskLinkHint)),
			mcpgo.WithNumber("state_id", mcpgo.Description("State ID from get_project_context. Always set it: an issue without a state is hidden from the board.")),
			mcpgo.WithNumber("severity_id", mcpgo.Description("Severity ID from get_project_context. Should be set.")),
			mcpgo.WithNumber("issue_type_id", mcpgo.Description("Issue type ID from get_project_context. Should be set.")),
			mcpgo.WithNumber("assigned_to_id", mcpgo.Description("User ID to assign")),
			mcpgo.WithNumber("estimated", mcpgo.Description("Estimated seconds")),
			mcpgo.WithNumber("points", mcpgo.Description("Story points")),
			mcpgo.WithString("scheduled_at", mcpgo.Description("Scheduled datetime (RFC3339)")),
			mcpgo.WithArray("tag_ids", mcpgo.Description("Tag IDs from list_tags to put on the issue"), mcpgo.WithNumberItems()),
			mcpgo.WithObject("custom_fields", mcpgo.Description(
				"Custom field values as a key→value object, e.g. {\"impact\": 7, \"reviewed\": true}. "+
					"Keys are the field keys from list_custom_fields; call it first, an unknown key is rejected. "+
					"Each value must match the field's fieldType: text=string, number=number, "+
					"boolean=true or false, date=RFC3339 string, select=the numeric idOption of one of "+
					"that field's options, never its label. A key set to null clears the value; an omitted "+
					"key falls back to the field's defaultValue, or stays empty when it has none. "+
					"A field with isRequired must be present here unless it has a defaultValue, "+
					"or creation fails and the error names the missing keys.")),
			mcpgo.WithString("idempotency_key", mcpgo.Description("Unique key to prevent duplicate creation on retry")),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleCreateIssue(ctx, req, dispatcher)
		},
	)
	server.AddTool(
		mcpgo.NewTool("update_issue",
			mcpgo.WithDescription("Update an existing issue (only provided fields are changed)"),
			mcpgo.WithNumber("project_id", mcpgo.Required(), mcpgo.Description("Project ID")),
			mcpgo.WithNumber("issue_id", mcpgo.Required(), mcpgo.Description("Public issue ID (idIssuePublic)")),
			mcpgo.WithString("title", mcpgo.Description("New title")),
			mcpgo.WithString("description", mcpgo.Description("New description, Markdown."+taskLinkHint)),
			mcpgo.WithNumber("state_id", mcpgo.Description("New state ID")),
			mcpgo.WithNumber("severity_id", mcpgo.Description("New severity ID")),
			mcpgo.WithNumber("issue_type_id", mcpgo.Description("New issue type ID")),
			mcpgo.WithNumber("assigned_to_id", mcpgo.Description("New assignee user ID")),
			mcpgo.WithNumber("estimated", mcpgo.Description("New estimated seconds")),
			mcpgo.WithNumber("points", mcpgo.Description("New story points")),
			mcpgo.WithString("scheduled_at", mcpgo.Description("New scheduled datetime (RFC3339)")),
			mcpgo.WithArray("tag_ids", mcpgo.Description("Replace the issue's tags with these tag IDs from list_tags; an empty array removes all tags. Omit to keep the tags unchanged."), mcpgo.WithNumberItems()),
			mcpgo.WithObject("custom_fields", mcpgo.Description(
				"Custom field values as a key→value object, e.g. {\"impact\": 7, \"reviewed\": true}. "+
					"Keys are the field keys from list_custom_fields; call it first, an unknown key is rejected. "+
					"Each value must match the field's fieldType: text=string, number=number, "+
					"boolean=true or false, date=RFC3339 string, select=the numeric idOption of one of "+
					"that field's options, never its label. Send only the keys you are changing: an omitted "+
					"key keeps its stored value, a key set to null clears it, and a required field "+
					"cannot be set to null.")),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleUpdateIssue(ctx, req, dispatcher)
		},
	)
	server.AddTool(
		mcpgo.NewTool("bulk_update_issues",
			mcpgo.WithDescription("Update state, severity, issue type, assignee or tags on multiple issues atomically"),
			mcpgo.WithNumber("project_id", mcpgo.Required(), mcpgo.Description("Project ID")),
			mcpgo.WithArray("issue_ids", mcpgo.Required(), mcpgo.Description("Public issue IDs to update"), mcpgo.WithNumberItems()),
			mcpgo.WithNumber("state_id", mcpgo.Description("State ID to apply to all")),
			mcpgo.WithNumber("severity_id", mcpgo.Description("Severity ID to apply to all")),
			mcpgo.WithNumber("issue_type_id", mcpgo.Description("Issue type ID to apply to all")),
			mcpgo.WithNumber("assigned_to_id", mcpgo.Description("Assignee user ID to apply to all")),
			mcpgo.WithArray("add_tag_ids", mcpgo.Description("Tag IDs to add to every issue; other tags stay"), mcpgo.WithNumberItems()),
			mcpgo.WithArray("remove_tag_ids", mcpgo.Description("Tag IDs to remove from every issue; other tags stay"), mcpgo.WithNumberItems()),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleBulkUpdateIssues(ctx, req, dispatcher)
		},
	)
}

func handleListIssues(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	projectID := req.GetInt("project_id", 0)
	if projectID == 0 {
		return mcpgo.NewToolResultError("project_id is required"), nil
	}
	bearer := req.Header.Get("Authorization")

	query := url.Values{}
	if title := req.GetString("title_search", ""); title != "" {
		query.Set("title", title)
	}
	for _, id := range req.GetIntSlice("state_ids", nil) {
		query.Add("idsState", strconv.Itoa(id))
	}
	for _, id := range req.GetIntSlice("severity_ids", nil) {
		query.Add("idsSeverity", strconv.Itoa(id))
	}
	for _, id := range req.GetIntSlice("issue_type_ids", nil) {
		query.Add("idsIssueType", strconv.Itoa(id))
	}
	if req.GetBool("issue_type_unset", false) {
		query.Set("issueTypeUnset", "true")
	}
	for _, id := range req.GetIntSlice("assigned_to_ids", nil) {
		query.Add("idsAssignedTo", strconv.Itoa(id))
	}
	for _, id := range req.GetIntSlice("tag_ids", nil) {
		query.Add("idsTag", strconv.Itoa(id))
	}
	if req.GetBool("tag_unset", false) {
		query.Set("tagUnset", "true")
	}
	if req.GetBool("exclude_final_states", false) {
		query.Set("excludeFinalStates", "true")
	}
	if within := req.GetString("updated_within", ""); within != "" {
		query.Set("updateAtWithin", within)
	}
	if within := req.GetString("created_within", ""); within != "" {
		query.Set("createAtWithin", within)
	}
	limit := req.GetInt("limit", 50)
	if limit > 200 {
		limit = 200
	}
	query.Set("limit", strconv.Itoa(limit))
	if offset := req.GetInt("offset", -1); offset >= 0 {
		query.Set("offset", strconv.Itoa(offset))
	}
	query.Set("includeCustomFields", "true")

	path := fmt.Sprintf("/api/private/project/%d/issue?%s", projectID, query.Encode())
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "GET",
		Path:     path,
		Bearer:   bearer,
		ToolName: "list_issues",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	return mcpgo.NewToolResultText(string(resp.Body)), nil
}

func handleSearchIssues(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	projectID := req.GetInt("project_id", 0)
	if projectID == 0 {
		return mcpgo.NewToolResultError("project_id is required"), nil
	}
	searchQuery := req.GetString("query", "")
	if searchQuery == "" {
		return mcpgo.NewToolResultError("query is required"), nil
	}
	bearer := req.Header.Get("Authorization")

	limit := req.GetInt("limit", 20)
	if limit > 100 {
		limit = 100
	}
	query := url.Values{}
	query.Set("search", searchQuery)
	query.Set("limit", strconv.Itoa(limit))

	path := fmt.Sprintf("/api/private/project/%d/issue?%s", projectID, query.Encode())
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "GET",
		Path:     path,
		Bearer:   bearer,
		ToolName: "search_issues",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	return mcpgo.NewToolResultText(string(resp.Body)), nil
}

func handleGetMyIssues(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	bearer := req.Header.Get("Authorization")

	query := url.Values{}
	if projectID := req.GetInt("project_id", 0); projectID > 0 {
		query.Set("idProject", strconv.Itoa(projectID))
	}
	limit := req.GetInt("limit", 50)
	if limit > 200 {
		limit = 200
	}
	query.Set("limit", strconv.Itoa(limit))
	if offset := req.GetInt("offset", -1); offset >= 0 {
		query.Set("offset", strconv.Itoa(offset))
	}

	path := fmt.Sprintf("/api/private/my-issues?%s", query.Encode())
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "GET",
		Path:     path,
		Bearer:   bearer,
		ToolName: "get_my_issues",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	return mcpgo.NewToolResultText(string(resp.Body)), nil
}

func handleGetIssue(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	projectID := req.GetInt("project_id", 0)
	if projectID == 0 {
		return mcpgo.NewToolResultError("project_id is required"), nil
	}
	issueID := req.GetInt("issue_id", 0)
	if issueID == 0 {
		return mcpgo.NewToolResultError("issue_id is required"), nil
	}
	bearer := req.Header.Get("Authorization")

	path := fmt.Sprintf("/api/private/project/%d/issue/%d", projectID, issueID)
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "GET",
		Path:     path,
		Bearer:   bearer,
		ToolName: "get_issue",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	return mcpgo.NewToolResultText(string(resp.Body)), nil
}

func handleCreateIssue(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	projectID := req.GetInt("project_id", 0)
	if projectID == 0 {
		return mcpgo.NewToolResultError("project_id is required"), nil
	}
	title := req.GetString("title", "")
	if title == "" {
		return mcpgo.NewToolResultError("title is required"), nil
	}
	bearer := req.Header.Get("Authorization")

	body := map[string]any{
		"idProject": projectID,
		"title":     title,
	}
	if desc := req.GetString("description", ""); desc != "" {
		body["description"] = desc
	}
	stateID := req.GetInt("state_id", 0)
	sevID := req.GetInt("severity_id", 0)
	typeID := req.GetInt("issue_type_id", 0)
	// REST deliberately keeps a missing state, severity or issue type NULL
	// (the UI creates stateless issues on purpose), but an issue without a
	// state never shows on the board, so an agent that forgets state_id
	// would create work nobody sees. When any of the three is left out,
	// fill it from the project's configured defaults; an id the caller set
	// wins, and a project without a default keeps the field empty.
	if stateID <= 0 || sevID <= 0 || typeID <= 0 {
		fillProjectDefaultRefs(ctx, dispatcher, bearer, projectID, &stateID, &sevID, &typeID)
	}
	if stateID > 0 {
		body["idState"] = stateID
	}
	if sevID > 0 {
		body["idSeverity"] = sevID
	}
	if typeID > 0 {
		body["idIssueType"] = typeID
	}
	if assignedTo := req.GetInt("assigned_to_id", 0); assignedTo > 0 {
		body["assignedTo"] = assignedTo
	}
	if estimated := req.GetInt("estimated", 0); estimated > 0 {
		body["estimated"] = estimated
	}
	// Presence check (not > 0) so 0-point issues are settable at create.
	if val, ok := req.GetArguments()["points"]; ok {
		body["points"] = val
	}
	if scheduledAt := req.GetString("scheduled_at", ""); scheduledAt != "" {
		body["scheduledAt"] = scheduledAt
	}
	if customFields, ok := req.GetArguments()["custom_fields"]; ok {
		body["customFields"] = customFields
	}
	if tagIDs := req.GetIntSlice("tag_ids", nil); len(tagIDs) > 0 {
		body["idsTag"] = tagIDs
	}

	idempotencyKey := req.GetString("idempotency_key", "")

	path := fmt.Sprintf("/api/private/project/%d/issue", projectID)
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:         "POST",
		Path:           path,
		Body:           body,
		Bearer:         bearer,
		ToolName:       "create_issue",
		IdempotencyKey: idempotencyKey,
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	return mcpgo.NewToolResultText(string(resp.Body)), nil
}

// fillProjectDefaultRefs replaces the ids create_issue left empty with the
// project's default state, severity and issue type (project settings). Ids the
// caller set are kept, and a default the project does not configure leaves the
// field empty, so it is simply not sent, as before. Loading the project is
// best effort: whoever may create an issue can also read the project, so a
// failed load means the create call fails anyway — on any failure the ids come
// back unchanged and the create request surfaces the error itself.
func fillProjectDefaultRefs(ctx context.Context, dispatcher *Dispatcher, bearer string, projectID int, stateID, sevID, typeID *int) {
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "GET",
		Path:     fmt.Sprintf("/api/private/project/%d", projectID),
		Bearer:   bearer,
		ToolName: "create_issue",
	})
	if err != nil || resp.IsError {
		return
	}
	var project model.Project
	if err := json.Unmarshal(resp.Body, &project); err != nil {
		return
	}
	if *stateID <= 0 && project.IdStateDefault != nil {
		*stateID = int(*project.IdStateDefault)
	}
	if *sevID <= 0 && project.IdSeverityDefault != nil {
		*sevID = int(*project.IdSeverityDefault)
	}
	if *typeID <= 0 && project.IdIssueTypeDefault != nil {
		*typeID = int(*project.IdIssueTypeDefault)
	}
}

func handleUpdateIssue(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	projectID := req.GetInt("project_id", 0)
	if projectID == 0 {
		return mcpgo.NewToolResultError("project_id is required"), nil
	}
	issueID := req.GetInt("issue_id", 0)
	if issueID == 0 {
		return mcpgo.NewToolResultError("issue_id is required"), nil
	}
	bearer := req.Header.Get("Authorization")

	args := req.GetArguments()
	body := map[string]any{
		"idProject":     projectID,
		"idIssuePublic": issueID,
	}
	fieldMap := map[string]string{
		"title":        "title",
		"description":  "description",
		"scheduled_at": "scheduledAt",
	}
	for argKey, bodyKey := range fieldMap {
		if val, ok := args[argKey]; ok {
			body[bodyKey] = val
		}
	}
	numericMap := map[string]string{
		"state_id":       "idState",
		"severity_id":    "idSeverity",
		"issue_type_id":  "idIssueType",
		"assigned_to_id": "assignedTo",
		"estimated":      "estimated",
		"points":         "points",
	}
	for argKey, bodyKey := range numericMap {
		if val, ok := args[argKey]; ok {
			body[bodyKey] = val
		}
	}
	if customFields, ok := args["custom_fields"]; ok {
		body["customFields"] = customFields
	}
	if _, ok := args["tag_ids"]; ok {
		body["idsTag"] = req.GetIntSlice("tag_ids", []int{})
	}

	path := fmt.Sprintf("/api/private/project/%d/issue/%d", projectID, issueID)
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "PATCH",
		Path:     path,
		Body:     body,
		Bearer:   bearer,
		ToolName: "update_issue",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	return mcpgo.NewToolResultText(string(resp.Body)), nil
}

func handleBulkUpdateIssues(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	projectID := req.GetInt("project_id", 0)
	if projectID == 0 {
		return mcpgo.NewToolResultError("project_id is required"), nil
	}
	issueIDs := req.GetIntSlice("issue_ids", nil)
	if len(issueIDs) == 0 {
		return mcpgo.NewToolResultError("issue_ids is required and must be non-empty"), nil
	}
	bearer := req.Header.Get("Authorization")

	args := req.GetArguments()
	type entry struct {
		IdIssuePublic  int   `json:"idIssuePublic"`
		IdState        *int  `json:"idState,omitempty"`
		IdSeverity     *int  `json:"idSeverity,omitempty"`
		IdIssueType    *int  `json:"idIssueType,omitempty"`
		IdUserAssigned *int  `json:"idUserAssigned,omitempty"`
		AddIdsTag      []int `json:"addIdsTag,omitempty"`
		RemoveIdsTag   []int `json:"removeIdsTag,omitempty"`
	}

	stateID := req.GetInt("state_id", 0)
	sevID := req.GetInt("severity_id", 0)
	typeID := req.GetInt("issue_type_id", 0)
	assignedTo := req.GetInt("assigned_to_id", 0)
	addTagIDs := req.GetIntSlice("add_tag_ids", nil)
	removeTagIDs := req.GetIntSlice("remove_tag_ids", nil)

	entries := make([]entry, len(issueIDs))
	for i, id := range issueIDs {
		e := entry{IdIssuePublic: id, AddIdsTag: addTagIDs, RemoveIdsTag: removeTagIDs}
		if _, ok := args["state_id"]; ok && stateID > 0 {
			e.IdState = &stateID
		}
		if _, ok := args["severity_id"]; ok && sevID > 0 {
			e.IdSeverity = &sevID
		}
		if _, ok := args["issue_type_id"]; ok && typeID > 0 {
			e.IdIssueType = &typeID
		}
		if _, ok := args["assigned_to_id"]; ok && assignedTo > 0 {
			e.IdUserAssigned = &assignedTo
		}
		entries[i] = e
	}

	path := fmt.Sprintf("/api/private/project/%d/issue/batch", projectID)
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "PATCH",
		Path:     path,
		Body:     map[string]any{"issues": entries},
		Bearer:   bearer,
		ToolName: "bulk_update_issues",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	return mcpgo.NewToolResultText(string(resp.Body)), nil
}
