package mcp

import (
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestReportToolSet_ChatReadsAndTheGuide(t *testing.T) {
	names := listTools(t, "/mcp/report/http")
	require.True(t, names["get_report_guide"])
	delete(names, "get_report_guide")
	require.Equal(t, listTools(t, "/mcp/chat/http"), names)

	for _, path := range []string{"/mcp/http", "/mcp/plan/http", "/mcp/chat/http"} {
		require.False(t, listTools(t, path)["get_report_guide"], path)
	}
}

func TestReportCompleteStage_TakesADefinition(t *testing.T) {
	tool := buildMCPServer(NewDispatcher(gin.New()), StageReport).GetTool("complete_stage")
	require.NotNil(t, tool)
	properties := tool.Tool.InputSchema.Properties

	require.ElementsMatch(t, constants.ReportMessageKinds, properties["message_kind"].(map[string]any)["enum"])
	require.Equal(t, "object", properties["definition"].(map[string]any)["type"])
	require.NotContains(t, properties, "branch_name")

	for _, stage := range []string{StageAll, StagePlan, StageChat} {
		other := buildMCPServer(NewDispatcher(gin.New()), stage).GetTool("complete_stage")
		require.NotContains(t, other.Tool.InputSchema.Properties, "definition", stage)
	}
}
