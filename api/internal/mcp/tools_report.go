package mcp

import (
	"context"

	"github.com/bitmaster-sk/rurdesk/api/internal/report"
	mcpgo "github.com/mark3labs/mcp-go/mcp"
	mcpsdk "github.com/mark3labs/mcp-go/server"
)

// registerReportTools offers the guide to a report turn only.
func registerReportTools(server *mcpsdk.MCPServer, dispatcher *Dispatcher, stage string) {
	if stage != StageReport {
		return
	}
	server.AddTool(
		mcpgo.NewTool("get_report_guide",
			mcpgo.WithDescription("How to write a report definition: its shape, rules, examples and the catalog of everything a report may contain. Read it before drafting a report."),
			mcpgo.WithReadOnlyHintAnnotation(true),
		),
		func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
			return handleGetReportGuide(ctx, req, dispatcher)
		},
	)
}

func handleGetReportGuide(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "GET",
		Path:     "/api/private/report/catalog",
		Bearer:   req.Header.Get("Authorization"),
		ToolName: "get_report_guide",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	return mcpgo.NewToolResultText(report.Guide() + "\n## Catalog\n\n" + string(resp.Body)), nil
}
