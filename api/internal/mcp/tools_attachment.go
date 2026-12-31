package mcp

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/google/uuid"
	mcpgo "github.com/mark3labs/mcp-go/mcp"
	mcpsdk "github.com/mark3labs/mcp-go/server"
)

const issueIdDescription = "Internal issue ID (the idIssue field of a task, not its #number)"

// registerAttachmentTools exposes attachments as one-time links: files never travel through MCP,
// the client moves the bytes with curl.
func registerAttachmentTools(server *mcpsdk.MCPServer, dispatcher *Dispatcher, stage string) {
	server.AddTool(
		mcpgo.NewTool("get_attachment",
			mcpgo.WithDescription(`Get an attachment's metadata and a one-time download link, valid 5 minutes. `+
				`The file is not returned here: download it with curl -fSL -o "${TMPDIR:-/tmp}/<localName>" "<url>", never into a repository checkout. `+
				`Use localName, never fileName, in a shell command. `+
				`url carries the tracker's public address; path is the same link without it, for a client that reaches the tracker at another address. `+
				`Attachment ids are the UUIDs in [name](attachment:<uuid>) links of task descriptions and comments.`),
			mcpgo.WithString("attachment_id", mcpgo.Required(), mcpgo.Description("Attachment ID (UUID)")),
			mcpgo.WithReadOnlyHintAnnotation(true),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleGetAttachment(ctx, req, dispatcher)
		},
	)
	server.AddTool(
		mcpgo.NewTool("list_attachments",
			mcpgo.WithDescription("List the files attached to a task: those linked from its description (idMessage null) and from its comments."),
			mcpgo.WithNumber("issue_id", mcpgo.Required(), mcpgo.Description(issueIdDescription)),
			mcpgo.WithReadOnlyHintAnnotation(true),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleListAttachments(ctx, req, dispatcher)
		},
	)
	// The one write tool of the plan stage: a conversation cannot upload, every other stage can.
	if isConversation(stage) {
		return
	}
	server.AddTool(
		mcpgo.NewTool("upload_attachment",
			mcpgo.WithDescription(`Get a one-time upload link for a task, valid 5 minutes. `+
				`Send the file with curl --fail-with-body -sS -T <local file> "<url>"; the answer holds idAttachment and a markdown link. `+
				`url carries the tracker's public address; path is the same link without it, for a client that reaches the tracker at another address. `+
				`Put that link into a comment (post_issue_message), the task description (update_issue) or the message of complete_stage, whichever of these tools you have, or the file is deleted after 24 hours. `+
				`Allowed: images (PNG, JPEG, GIF, WebP, BMP), PDF, plain text, ZIP, GZIP, RAR; no SVG, no HTML. `+
				`The size limit is set by the admin, 25 MB by default. `+
				`curl reports ATTACHMENT_TOO_LARGE or ATTACHMENT_TYPE_NOT_ALLOWED; after a refused type ask for a new link.`),
			mcpgo.WithNumber("issue_id", mcpgo.Required(), mcpgo.Description(issueIdDescription)),
			mcpgo.WithString("file_name", mcpgo.Required(), mcpgo.Description("Name the file gets in the tracker")),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleUploadAttachment(ctx, req, dispatcher)
		},
	)
}

type attachmentLinkResult struct {
	IdAttachment     uuid.UUID `json:"idAttachment"`
	FileName         string    `json:"fileName"`
	MimeType         string    `json:"mimeType"`
	Size             int64     `json:"size"`
	LocalName        string    `json:"localName"`
	Url              string    `json:"url"`
	Path             string    `json:"path"`
	ExpiresInSeconds int       `json:"expiresInSeconds"`
}

type uploadLinkResult struct {
	Url              string `json:"url"`
	Path             string `json:"path"`
	Method           string `json:"method"`
	ExpiresInSeconds int    `json:"expiresInSeconds"`
}

func handleGetAttachment(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	idAttachment, err := uuid.Parse(req.GetString("attachment_id", ""))
	if err != nil {
		return mcpgo.NewToolResultError("attachment_id must be a UUID"), nil
	}
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "GET",
		Path:     fmt.Sprintf("/api/private/attachment/%s/download-temp-link", idAttachment),
		Bearer:   req.Header.Get("Authorization"),
		ToolName: "get_attachment",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	var tempLink model.AttachmentTempLinkRes
	if err := json.Unmarshal(resp.Body, &tempLink); err != nil || tempLink.Attachment == nil {
		return mcpgo.NewToolResultError("unexpected download temp link response"), nil
	}
	return jsonToolResult(attachmentLinkResult{
		IdAttachment:     tempLink.Attachment.IdAttachment,
		FileName:         tempLink.Attachment.FileName,
		MimeType:         tempLink.Attachment.MimeType,
		Size:             tempLink.Attachment.Size,
		LocalName:        tempLink.LocalName,
		Url:              internalBaseSentinel + tempLink.Path,
		Path:             tempLink.Path,
		ExpiresInSeconds: tempLink.ExpiresInSeconds,
	})
}

func handleListAttachments(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	idIssue := req.GetInt("issue_id", 0)
	if idIssue == 0 {
		return mcpgo.NewToolResultError("issue_id is required"), nil
	}
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "GET",
		Path:     fmt.Sprintf("/api/private/issue/%d/attachment", idIssue),
		Bearer:   req.Header.Get("Authorization"),
		ToolName: "list_attachments",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	return mcpgo.NewToolResultText(string(resp.Body)), nil
}

func handleUploadAttachment(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	idIssue := req.GetInt("issue_id", 0)
	fileName := req.GetString("file_name", "")
	if idIssue == 0 || fileName == "" {
		return mcpgo.NewToolResultError("issue_id and file_name are required"), nil
	}
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "POST",
		Path:     fmt.Sprintf("/api/private/issue/%d/attachment/upload-temp-link", idIssue),
		Body:     map[string]any{"fileName": fileName},
		Bearer:   req.Header.Get("Authorization"),
		ToolName: "upload_attachment",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	var tempLink model.AttachmentTempLinkRes
	if err := json.Unmarshal(resp.Body, &tempLink); err != nil {
		return mcpgo.NewToolResultError("unexpected upload temp link response"), nil
	}
	return jsonToolResult(uploadLinkResult{
		Url:              internalBaseSentinel + tempLink.Path,
		Path:             tempLink.Path,
		Method:           "PUT",
		ExpiresInSeconds: tempLink.ExpiresInSeconds,
	})
}

func jsonToolResult(result any) (*mcpgo.CallToolResult, error) {
	encoded, err := json.Marshal(result)
	if err != nil {
		return nil, fmt.Errorf("encoding tool result: %w", err)
	}
	return mcpgo.NewToolResultText(string(encoded)), nil
}
