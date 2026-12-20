package mcp

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func decodeResult(t *testing.T, text string) map[string]any {
	t.Helper()
	decoded := map[string]any{}
	require.NoError(t, json.Unmarshal([]byte(text), &decoded))
	return decoded
}

func TestGetAttachment_ReturnsMetadataAndLink(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.GET("/api/private/attachment/:id/download-temp-link", func(c *gin.Context) {
		c.String(http.StatusOK, `{"path":"/api/public/attachment-temp-link/tok","expiresInSeconds":300,"localName":"a.zip","attachment":{"idAttachment":"11111111-1111-1111-1111-111111111111","fileName":"a.zip","mimeType":"application/zip","size":5}}`)
	})

	result, err := handleGetAttachment(context.Background(), toolRequest("get_attachment", map[string]any{
		"attachment_id": "11111111-1111-1111-1111-111111111111",
	}), NewDispatcher(engine))

	require.NoError(t, err)
	require.False(t, result.IsError, resultText(t, result))
	decoded := decodeResult(t, resultText(t, result))
	assert.Equal(t, internalBaseSentinel+"/api/public/attachment-temp-link/tok", decoded["url"])
	assert.Equal(t, "/api/public/attachment-temp-link/tok", decoded["path"])
	assert.Equal(t, "a.zip", decoded["fileName"])
	assert.Equal(t, "a.zip", decoded["localName"])
	assert.Equal(t, float64(5), decoded["size"])
	assert.Equal(t, "application/zip", decoded["mimeType"])
	assert.Equal(t, "11111111-1111-1111-1111-111111111111", decoded["idAttachment"])
	assert.Equal(t, float64(300), decoded["expiresInSeconds"])
}

func TestGetAttachment_RejectsNonUuid(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	isCalled := false
	engine.NoRoute(func(c *gin.Context) {
		isCalled = true
		c.Status(http.StatusOK)
	})

	result, err := handleGetAttachment(context.Background(), toolRequest("get_attachment", map[string]any{
		"attachment_id": "../user",
	}), NewDispatcher(engine))

	require.NoError(t, err)
	require.True(t, result.IsError)
	assert.Contains(t, resultText(t, result), "attachment_id must be a UUID")
	assert.False(t, isCalled)
}

func TestGetAttachment_Forbidden(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.GET("/api/private/attachment/:id/download-temp-link", func(c *gin.Context) {
		c.String(http.StatusForbidden, `{"code":"FORBIDDEN","message":"forbidden"}`)
	})

	result, err := handleGetAttachment(context.Background(), toolRequest("get_attachment", map[string]any{
		"attachment_id": "11111111-1111-1111-1111-111111111111",
	}), NewDispatcher(engine))

	require.NoError(t, err)
	require.True(t, result.IsError)
	assert.Contains(t, resultText(t, result), "forbidden")
}

func TestUploadAttachment_SendsFileName(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	var capturedPath string
	var captured map[string]any
	engine.POST("/api/private/issue/:idIssue/attachment/upload-temp-link", func(c *gin.Context) {
		capturedPath = c.Request.URL.Path
		captured = captureJSON(t, c)
		c.String(http.StatusOK, `{"path":"/api/public/attachment-temp-link/up","expiresInSeconds":300}`)
	})

	result, err := handleUploadAttachment(context.Background(), toolRequest("upload_attachment", map[string]any{
		"issue_id":  float64(407),
		"file_name": "notes.txt",
	}), NewDispatcher(engine))

	require.NoError(t, err)
	require.False(t, result.IsError, resultText(t, result))
	assert.Equal(t, "/api/private/issue/407/attachment/upload-temp-link", capturedPath)
	assert.Equal(t, map[string]any{"fileName": "notes.txt"}, captured)
	decoded := decodeResult(t, resultText(t, result))
	assert.Equal(t, "PUT", decoded["method"])
	assert.Equal(t, internalBaseSentinel+"/api/public/attachment-temp-link/up", decoded["url"])
	assert.Equal(t, "/api/public/attachment-temp-link/up", decoded["path"])
	assert.Equal(t, float64(300), decoded["expiresInSeconds"])
}

func TestUploadAttachment_RequiresArguments(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()

	for name, arguments := range map[string]map[string]any{
		"no file name": {"issue_id": float64(407)},
		"no issue id":  {"file_name": "notes.txt"},
	} {
		t.Run(name, func(t *testing.T) {
			result, err := handleUploadAttachment(context.Background(), toolRequest("upload_attachment", arguments), NewDispatcher(engine))
			require.NoError(t, err)
			assert.True(t, result.IsError)
		})
	}
}

func TestListAttachments_CallsIssueRoute(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	var capturedPath string
	engine.GET("/api/private/issue/:idIssue/attachment", func(c *gin.Context) {
		capturedPath = c.Request.URL.Path
		c.String(http.StatusOK, `[{"idAttachment":"11111111-1111-1111-1111-111111111111","fileName":"a.zip"}]`)
	})

	result, err := handleListAttachments(context.Background(), toolRequest("list_attachments", map[string]any{
		"issue_id": float64(407),
	}), NewDispatcher(engine))

	require.NoError(t, err)
	require.False(t, result.IsError, resultText(t, result))
	assert.Equal(t, "/api/private/issue/407/attachment", capturedPath)
	assert.Contains(t, resultText(t, result), `"fileName":"a.zip"`)
}

func TestAttachmentTools_PerStage(t *testing.T) {
	for _, stage := range []string{StagePlan, StageAll} {
		server := buildMCPServer(NewDispatcher(gin.New()), stage)
		for _, name := range []string{"get_attachment", "list_attachments", "upload_attachment"} {
			assert.NotNil(t, server.GetTool(name), "stage %s must expose %s", stage, name)
		}
	}
}
