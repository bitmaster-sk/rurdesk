package test

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/suite"
)

// McpAttachmentSuite calls the attachment tools through /mcp/http, so the origin rewrite and the
// public redeem routes are part of what it checks.
type McpAttachmentSuite struct {
	suite.Suite
	App           *issue.Application
	MemberToken   string
	OutsiderToken string
	Issue         model.Issue
	Attachment    model.AttachmentRes
	McpSessionID  string
}

func TestMcpAttachmentSuite(t *testing.T) {
	suite.Run(t, new(McpAttachmentSuite))
}

func (s *McpAttachmentSuite) SetupSuite() {
	s.App = Setup(s.T())
	admin := Token(s.T(), s.App)
	s.MemberToken = createUserAsAdmin(s.T(), s.App, admin,
		`{"name":"mcp attachment member","email":"mcp-attachment-member@test.sk","password":"kreslo"}`)
	s.OutsiderToken = createUserAsAdmin(s.T(), s.App, admin,
		`{"name":"mcp attachment outsider","email":"mcp-attachment-outsider@test.sk","password":"kreslo"}`)
	idMember := idOfUser(s.T(), s.App, admin, "mcp-attachment-member@test.sk")

	idProject := createProject(s.T(), s.App, admin, "mcp-attachment-project")
	addMember(s.T(), s.App, admin, idProject, idMember)
	s.Issue = createIssue(s.T(), s.App, admin, idProject, "mcp attachment issue")
	s.Attachment = uploadAttachmentOk(s.T(), s.App, s.MemberToken, model.IssueRecipientType, s.Issue.IdIssue, "secret-plan.png", pngContent)
	s.McpSessionID = s.mcpInitialize()
}

func (s *McpAttachmentSuite) mcpInitialize() string {
	body := `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{` +
		`"protocolVersion":"2024-11-05","capabilities":{},` +
		`"clientInfo":{"name":"integration-test","version":"1.0.0"}}}`
	res := RequestWithHeaders(s.T(), s.App, "POST", "/mcp/http", body, map[string]string{
		"Content-Type":  "application/json",
		"Accept":        "application/json, text/event-stream",
		"Authorization": "Bearer " + s.MemberToken,
	})
	s.Require().Equal(http.StatusOK, res.StatusCode, readBody(s.T(), res))
	sessionID := res.Header.Get("Mcp-Session-Id")
	s.Require().NotEmpty(sessionID)
	return sessionID
}

func (s *McpAttachmentSuite) callTool(token, name string, arguments map[string]any) mcpToolResult {
	call, err := json.Marshal(map[string]any{
		"jsonrpc": "2.0", "id": 2, "method": "tools/call",
		"params": map[string]any{"name": name, "arguments": arguments},
	})
	s.Require().NoError(err)
	res := RequestWithHeaders(s.T(), s.App, "POST", "/mcp/http", string(call), map[string]string{
		"Content-Type":   "application/json",
		"Accept":         "application/json, text/event-stream",
		"Authorization":  "Bearer " + token,
		"Mcp-Session-Id": s.McpSessionID,
	})
	s.Require().Equal(http.StatusOK, res.StatusCode)

	var out mcpToolResult
	s.Require().NoError(json.NewDecoder(res.Body).Decode(&out))
	s.Require().Nil(out.Error)
	s.Require().Len(out.Result.Content, 1)
	return out
}

// linkPath checks the link a tool hands out and returns its path, which the test app serves.
func (s *McpAttachmentSuite) linkPath(rawUrl string) string {
	s.True(strings.HasPrefix(rawUrl, "http"), rawUrl)
	s.NotContains(rawUrl, "mcp.internal")
	parsed, err := url.Parse(rawUrl)
	s.Require().NoError(err)
	return parsed.Path
}

func (s *McpAttachmentSuite) Test_GetAttachment_LinkWorks() {
	out := s.callTool(s.MemberToken, "get_attachment", map[string]any{"attachment_id": s.Attachment.IdAttachment.String()})
	s.Require().False(out.Result.IsError, out.Result.Content[0].Text)

	var result struct {
		Url       string `json:"url"`
		FileName  string `json:"fileName"`
		LocalName string `json:"localName"`
	}
	s.Require().NoError(json.Unmarshal([]byte(out.Result.Content[0].Text), &result))
	s.Equal("secret-plan.png", result.FileName)
	s.Equal("secret-plan.png", result.LocalName)

	res := Request(s.T(), s.App, http.MethodGet, s.linkPath(result.Url), "", "")
	s.Require().Equal(http.StatusOK, res.StatusCode)
	body, err := io.ReadAll(res.Body)
	s.Require().NoError(err)
	s.Equal(pngContent, body)
}

func (s *McpAttachmentSuite) Test_GetAttachment_Outsider() {
	out := s.callTool(s.OutsiderToken, "get_attachment", map[string]any{"attachment_id": s.Attachment.IdAttachment.String()})
	s.True(out.Result.IsError)
	s.NotContains(out.Result.Content[0].Text, "secret-plan")
}

func (s *McpAttachmentSuite) Test_UploadAttachment_LinkWorks() {
	out := s.callTool(s.MemberToken, "upload_attachment", map[string]any{"issue_id": s.Issue.IdIssue, "file_name": "notes.txt"})
	s.Require().False(out.Result.IsError, out.Result.Content[0].Text)

	var result struct {
		Url    string `json:"url"`
		Method string `json:"method"`
	}
	s.Require().NoError(json.Unmarshal([]byte(out.Result.Content[0].Text), &result))
	s.Equal("PUT", result.Method)

	res := Request(s.T(), s.App, http.MethodPut, s.linkPath(result.Url), "hello from mcp", "")
	body := readBody(s.T(), res)
	s.Require().Equal(http.StatusOK, res.StatusCode, body)
	var uploaded model.AttachmentUploadedRes
	s.Require().NoError(json.Unmarshal([]byte(body), &uploaded))
	s.Equal(fmt.Sprintf("[notes.txt](attachment:%s)", uploaded.IdAttachment), uploaded.Markdown)
}
