package mcp

import (
	"context"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	mcpgo "github.com/mark3labs/mcp-go/mcp"
	mcpsdk "github.com/mark3labs/mcp-go/server"
)

// registerPlanTools registers the sole agent-only tool that ends a stage
// attempt. Available in every stage subset since every productive stage
// completes through it; a chat and a report turn get their own wording and message kinds.
func registerPlanTools(server *mcpsdk.MCPServer, dispatcher *Dispatcher, stage string) {
	handler := func(ctx context.Context, req mcpgo.CallToolRequest) (*mcpgo.CallToolResult, error) {
		return handleCompleteStage(ctx, req, dispatcher)
	}
	switch stage {
	case StageChat:
		server.AddTool(chatCompleteStageTool(), handler)
		return
	case StageReport:
		server.AddTool(reportCompleteStageTool(), handler)
		return
	}
	server.AddTool(
		mcpgo.NewTool("complete_stage",
			mcpgo.WithDescription(
				"End the current stage attempt. Required exactly once per stage_execute event. The outcome dictates the next state: output_submitted records a message and either moves to approval (design / implementation_plan), pr_open (implementation) or done (release_notes, where the message is the release notes); question_asked posts a brainstorming question and waits for the user; no_action_needed records that no clarification or output was necessary and the pipeline moves forward; errored marks the attempt failed so the user can decide Continue / Restart. The server validates outcome ↔ stage compatibility (e.g. question_asked is only valid in brainstorming).",
			),
			mcpgo.WithNumber("id_task", mcpgo.Required(), mcpgo.Description("The id_task from the stage_execute event payload.")),
			mcpgo.WithString("outcome", mcpgo.Required(), mcpgo.Description("One of: output_submitted, question_asked, no_action_needed, errored.")),
			mcpgo.WithString("message", mcpgo.Description("Output message body, plain markdown. Required when outcome=output_submitted or question_asked."+taskLinkHint)),
			mcpgo.WithString("message_kind",
				mcpgo.Enum(constants.AgentMessageKinds...),
				mcpgo.Description("What the message is. Required when message is set, a missing or unknown value is rejected with 400. Leave it out in the release_notes stage, where the message is the release notes. "+
					"brainstorming_question: a question to the user (brainstorming, outcome=question_asked). "+
					"brainstorming_complete: the brainstorming summary (brainstorming, outcome=output_submitted). "+
					"design: the design (design stage). "+
					"implementation_plan: the plan (implementation_plan stage). "+
					"pull_request_pushed: the implementation summary sent together with branch_name, the tracker opens the PR from it. "+
					"implementation_done: an implementation summary when the run already has its PR, e.g. after pushing review fixes. "+
					"review_reply: an answer to a review comment without changing code, sent with no branch_name; only valid once the PR exists.")),
			mcpgo.WithString("pr_url", mcpgo.Description("DEPRECATED — do not set. The tracker opens the PR/MR itself from branch_name. Kept only for backward compatibility.")),
			mcpgo.WithString("branch_name", mcpgo.Description("Branch you pushed to. Set only on implementation outcome=output_submitted — the tracker opens the PR/MR from it. Required until the run has a PR: an implementation output_submitted without it is rejected with 409.")),
			mcpgo.WithString("pr_title", mcpgo.Description("Title for the PR/MR the tracker will open. Set on implementation outcome=output_submitted; falls back to the issue title if empty.")),
			mcpgo.WithString("pr_body", mcpgo.Description("Markdown body/description for the PR/MR the tracker will open. Set on implementation outcome=output_submitted.")),
			mcpgo.WithNumber("tokens_used", mcpgo.Description("Tokens used by this stage attempt.")),
			mcpgo.WithNumber("duration_ms", mcpgo.Description("Wall time of this stage attempt in milliseconds.")),
			mcpgo.WithNumber("tool_calls", mcpgo.Description("Tool calls made by this stage attempt.")),
			mcpgo.WithString("error_reason", mcpgo.Description("Short machine-friendly reason. Required when outcome=errored.")),
			mcpgo.WithString("error_detail", mcpgo.Description("Free-form human-readable detail. Optional.")),
		),
		handler,
	)
}

// chatCompleteStageTool ends a chat turn: the message is the reply shown to the
// user in the conversation.
func chatCompleteStageTool() mcpgo.Tool {
	return turnCompleteStageTool(
		"End the current chat turn. Required exactly once per turn: output_submitted posts your message into the conversation; errored ends the turn with an error the user sees.",
		mcpgo.WithString("message_kind",
			mcpgo.Enum(constants.ChatMessageKinds...),
			mcpgo.Description("chat_reply: an answer to the user. task_draft: the task draft the user asked for, a Markdown document whose first line is \"# <title>\". Required when message is set.")),
	)
}

// reportCompleteStageTool ends a turn of a conversation about a report: the definition replaces
// what the user has in the report editor.
func reportCompleteStageTool() mcpgo.Tool {
	return turnCompleteStageTool(
		"End the current turn. Required exactly once per turn: output_submitted sends your message, and the report when you have one, to the user; errored ends the turn with an error the user sees. "+
			"A definition with mistakes is refused with a list of all of them and the turn stays open: correct them and call this tool again.",
		mcpgo.WithString("message_kind",
			mcpgo.Enum(constants.ReportMessageKinds...),
			mcpgo.Description("report_draft: a report, sent with definition. report_reply: a question or an explanation, sent without definition. Required when message is set.")),
		mcpgo.WithObject("definition", mcpgo.Description("The whole report definition as one JSON object, see get_report_guide. Required with report_draft, not allowed with report_reply.")),
	)
}

// turnCompleteStageTool holds what every conversation turn is completed with.
func turnCompleteStageTool(description string, options ...mcpgo.ToolOption) mcpgo.Tool {
	return mcpgo.NewTool("complete_stage", append([]mcpgo.ToolOption{
		mcpgo.WithDescription(description),
		mcpgo.WithNumber("id_task", mcpgo.Required(), mcpgo.Description("The id_task from the stage_execute event payload.")),
		mcpgo.WithString("outcome", mcpgo.Required(), mcpgo.Enum(constants.StageOutcomeOutputSubmitted, constants.StageOutcomeErrored),
			mcpgo.Description("output_submitted with your reply, or errored when you cannot answer.")),
		mcpgo.WithString("message", mcpgo.Description("Your reply, plain markdown. Required when outcome=output_submitted."+taskLinkHint)),
		mcpgo.WithNumber("tokens_used", mcpgo.Description("Tokens used by this turn.")),
		mcpgo.WithNumber("duration_ms", mcpgo.Description("Wall time of this turn in milliseconds.")),
		mcpgo.WithNumber("tool_calls", mcpgo.Description("Tool calls made by this turn.")),
		mcpgo.WithString("error_reason", mcpgo.Description("Short machine-friendly reason. Required when outcome=errored.")),
		mcpgo.WithString("error_detail", mcpgo.Description("Free-form human-readable detail. Optional.")),
	}, options...)...)
}

func handleCompleteStage(ctx context.Context, req mcpgo.CallToolRequest, dispatcher *Dispatcher) (*mcpgo.CallToolResult, error) {
	idTask := req.GetInt("id_task", 0)
	if idTask == 0 {
		return mcpgo.NewToolResultError("id_task is required"), nil
	}
	outcome := req.GetString("outcome", "")
	if outcome == "" {
		return mcpgo.NewToolResultError("outcome is required"), nil
	}

	body := map[string]any{"outcome": outcome}
	stringMappings := map[string]string{
		"message":      "message",
		"message_kind": "messageKind",
		"pr_url":       "prUrl",
		"branch_name":  "branchName",
		"pr_title":     "prTitle",
		"pr_body":      "prBody",
		"error_reason": "errorReason",
		"error_detail": "errorDetail",
	}
	for snake, camel := range stringMappings {
		if v := req.GetString(snake, ""); v != "" {
			body[camel] = v
		}
	}
	if definition, isSet := req.GetArguments()["definition"]; isSet {
		body["definition"] = definition
	}
	intMappings := map[string]string{
		"tokens_used": "tokensUsed",
		"duration_ms": "durationMs",
		"tool_calls":  "toolCallsCount",
	}
	for snake, camel := range intMappings {
		if v := req.GetInt(snake, -1); v >= 0 {
			body[camel] = v
		}
	}

	bearer := req.Header.Get("Authorization")
	resp, err := dispatcher.Request(ctx, RequestOpts{
		Method:   "POST",
		Path:     fmt.Sprintf("/api/private/agent/task/%d/complete", idTask),
		Body:     body,
		Bearer:   bearer,
		ToolName: "complete_stage",
	})
	if err != nil {
		return mcpgo.NewToolResultError(err.Error()), nil
	}
	if resp.IsError {
		return mcpgo.NewToolResultError(resp.ErrorMessage), nil
	}
	return mcpgo.NewToolResultText(string(resp.Body)), nil
}
