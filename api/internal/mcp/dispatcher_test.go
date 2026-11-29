package mcp_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/bitmaster-sk/rurdesk/api/internal/mcp"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newTestEngine(status int, body string, extraHeaders map[string]string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.GET("/test", func(c *gin.Context) {
		for k, v := range extraHeaders {
			c.Header(k, v)
		}
		if body != "" {
			c.String(status, body)
		} else {
			c.Status(status)
		}
	})
	engine.POST("/test", func(c *gin.Context) {
		c.Status(status)
	})
	return engine
}

func TestDispatcher_Success200(t *testing.T) {
	engine := newTestEngine(http.StatusOK, `{"id":1}`, nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{
		Method:   "GET",
		Path:     "/test",
		Bearer:   "Bearer tok123",
		ToolName: "test_tool",
	})

	require.NoError(t, err)
	assert.False(t, resp.IsError)
	assert.Equal(t, http.StatusOK, resp.StatusCode)
	assert.JSONEq(t, `{"id":1}`, string(resp.Body))
}

func TestDispatcher_ForwardsBearerHeaderUnchanged(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	var capturedBearer string
	engine.GET("/test", func(c *gin.Context) {
		capturedBearer = c.GetHeader("Authorization")
		c.Status(http.StatusOK)
	})
	d := mcp.NewDispatcher(engine)

	_, err := d.Request(context.Background(), mcp.RequestOpts{
		Method:   "GET",
		Path:     "/test",
		Bearer:   "Bearer my-api-key",
		ToolName: "test_tool",
	})

	require.NoError(t, err)
	assert.Equal(t, "Bearer my-api-key", capturedBearer)
}

func TestDispatcher_MCPHeaders(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	var capturedTool, capturedOrigin string
	engine.GET("/test", func(c *gin.Context) {
		capturedTool = c.GetHeader("X-MCP-Tool")
		capturedOrigin = c.GetHeader("X-MCP-Origin")
		c.Status(http.StatusOK)
	})
	d := mcp.NewDispatcher(engine)

	_, err := d.Request(context.Background(), mcp.RequestOpts{
		Method:   "GET",
		Path:     "/test",
		Bearer:   "Bearer tok",
		ToolName: "list_issues",
	})

	require.NoError(t, err)
	assert.Equal(t, "list_issues", capturedTool)
	assert.Equal(t, "mcp", capturedOrigin)
}

func TestDispatcher_400_InvalidRequest(t *testing.T) {
	engine := newTestEngine(http.StatusBadRequest, `{"error":"title required"}`, nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	assert.True(t, resp.IsError)
	assert.False(t, resp.IsAuthError)
	assert.Contains(t, resp.ErrorMessage, "invalid request")
}

func TestDispatcher_401_AuthenticationFailed(t *testing.T) {
	engine := newTestEngine(http.StatusUnauthorized, "", nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "", ToolName: "t"})

	require.NoError(t, err)
	assert.True(t, resp.IsError)
	assert.True(t, resp.IsAuthError)
	assert.Equal(t, "authentication failed", resp.ErrorMessage)
}

func TestDispatcher_401_PassesTheReasonOn(t *testing.T) {
	engine := newTestEngine(http.StatusUnauthorized, `{"code":"RUN_TOKEN_INVALID","message":"stop now"}`, nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer rdr_x", ToolName: "t"})

	require.NoError(t, err)
	assert.True(t, resp.IsError)
	assert.True(t, resp.IsAuthError)
	assert.Equal(t, "authentication failed: stop now", resp.ErrorMessage)
}

func TestDispatcher_401_DoesNotGuessTheReasonFromTheToken(t *testing.T) {
	engine := newTestEngine(http.StatusUnauthorized, "", nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer rdr_x", ToolName: "t"})

	require.NoError(t, err)
	assert.True(t, resp.IsAuthError)
	assert.Equal(t, "authentication failed", resp.ErrorMessage)
}

func TestDispatcher_403_Forbidden(t *testing.T) {
	engine := newTestEngine(http.StatusForbidden, "", nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	assert.True(t, resp.IsError)
	assert.Equal(t, "forbidden", resp.ErrorMessage)
}

func TestDispatcher_404_NotFound(t *testing.T) {
	engine := newTestEngine(http.StatusNotFound, "", nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	assert.True(t, resp.IsError)
	assert.Equal(t, "not found", resp.ErrorMessage)
}

func TestDispatcher_409_Conflict(t *testing.T) {
	engine := newTestEngine(http.StatusConflict, `{"error":"duplicate key"}`, nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	assert.True(t, resp.IsError)
	assert.Contains(t, resp.ErrorMessage, "conflict")
}

func TestDispatcher_422_Unprocessable(t *testing.T) {
	engine := newTestEngine(http.StatusUnprocessableEntity, `{"error":"cycle detected"}`, nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	assert.True(t, resp.IsError)
	assert.Contains(t, resp.ErrorMessage, "unprocessable")
}

func TestDispatcher_429_RateLimited(t *testing.T) {
	engine := newTestEngine(http.StatusTooManyRequests, "", map[string]string{"Retry-After": "60"})
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	assert.True(t, resp.IsError)
	assert.Contains(t, resp.ErrorMessage, "rate limited")
	assert.Contains(t, resp.ErrorMessage, "60")
}

func TestDispatcher_500_ServerError(t *testing.T) {
	engine := newTestEngine(http.StatusInternalServerError, "", nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	assert.True(t, resp.IsError)
	assert.Contains(t, resp.ErrorMessage, "server error")
	assert.Contains(t, resp.ErrorMessage, "500")
}

func TestDispatcher_EmptyBody_ReturnsNull(t *testing.T) {
	engine := newTestEngine(http.StatusOK, "", nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	assert.False(t, resp.IsError)
	assert.Equal(t, "null", string(resp.Body))
}

func TestDispatcher_400_LongNonJSONBodyCutOnRuneBoundary(t *testing.T) {
	engine := newTestEngine(http.StatusBadRequest, strings.Repeat("ť", 300), nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	require.True(t, resp.IsError)
	assert.Equal(t, "invalid request: "+strings.Repeat("ť", 200), resp.ErrorMessage)
	assert.True(t, utf8.ValidString(resp.ErrorMessage), "must not cut a rune in half")
}

func TestDispatcher_400_ShortDiacriticsBodyKeptWhole(t *testing.T) {
	engine := newTestEngine(http.StatusBadRequest, strings.Repeat("ť", 150), nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	require.True(t, resp.IsError)
	assert.Equal(t, "invalid request: "+strings.Repeat("ť", 150), resp.ErrorMessage)
}

func TestDispatcher_400_ThreeByteRuneNotSplit(t *testing.T) {
	engine := newTestEngine(http.StatusBadRequest, strings.Repeat("—", 100), nil)
	d := mcp.NewDispatcher(engine)

	resp, err := d.Request(context.Background(), mcp.RequestOpts{Method: "GET", Path: "/test", Bearer: "Bearer tok", ToolName: "t"})

	require.NoError(t, err)
	require.True(t, resp.IsError)
	assert.True(t, utf8.ValidString(resp.ErrorMessage), "must not cut a rune in half")
	assert.Equal(t, "invalid request: "+strings.Repeat("—", 100), resp.ErrorMessage)
}

func TestDispatcher_ForwardsExtraHeadersAndSkipsEmptyOnes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	received := http.Header{}
	engine.GET("/test", func(c *gin.Context) {
		received = c.Request.Header.Clone()
		c.Status(http.StatusOK)
	})
	d := mcp.NewDispatcher(engine)

	_, err := d.Request(context.Background(), mcp.RequestOpts{
		Method:  "GET",
		Path:    "/test",
		Bearer:  "Bearer key",
		Headers: map[string]string{"X-Rurdesk-Run": "42", "X-Empty": ""},
	})
	require.NoError(t, err)
	assert.Equal(t, "42", received.Get("X-Rurdesk-Run"))
	assert.Equal(t, "Bearer key", received.Get("Authorization"))
	_, present := received["X-Empty"]
	assert.False(t, present)
}
