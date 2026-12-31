package common

import (
	"path/filepath"
	"strings"
	"testing"
)

const reportPayload = `{"idRun": 42, "idProject": 1, "payload": {"idTask": 123, "stage": "report", "attemptNo": 1, "runToken": "t", "contextBundle": {
	"project": {"idProject": 1, "name": "Rurdesk"},
	"historyTruncated": true,
	"report": {"idReport": 5, "name": "Weekly", "description": "For the team", "definition": {"v":1,"filters":[],"blocks":[{"id":"mine"}]}},
	"reviewThread": [
		{"author": "user", "kind": "text", "body": "a report please", "createdAt": "2026-12-01"},
		{"author": "agent", "kind": "report_draft", "body": "Here it is.", "createdAt": "2026-12-01"},
		{"author": "user", "kind": "text", "body": "make it wider", "createdAt": "2026-12-01"}
	]}}}`

func reportTask() Task {
	return Task{IdTask: 100, IdRun: 500, IdUserAgent: 1, IdProject: 1, Stage: StageReport, AttemptNo: 1, RunToken: testRunToken, Report: &ReportContext{Name: "Weekly"}}
}

func TestParseStageExecutePayload_Report(t *testing.T) {
	task, err := parseStageExecutePayload(unmarshalEvent(t, reportPayload))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := ReportContext{
		ProjectName: "Rurdesk", Name: "Weekly", Description: "For the team",
		Definition: `{"v":1,"filters":[],"blocks":[{"id":"mine"}]}`, IsHistoryTruncated: true,
	}
	if task.Report == nil || *task.Report != want {
		t.Errorf("report = %+v, want %+v", task.Report, want)
	}
	if task.Chat != nil {
		t.Error("a report turn is not a chat turn")
	}
	if len(task.Conversation) != 3 || task.Conversation[1].Message != "Here it is." || task.Conversation[1].CreatorName != "agent" {
		t.Errorf("conversation = %+v", task.Conversation)
	}
}

func TestRenderPrompt_Report(t *testing.T) {
	task, err := parseStageExecutePayload(unmarshalEvent(t, reportPayload))
	if err != nil {
		t.Fatal(err)
	}
	prompt, err := RenderPrompt(task)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`"blocks":[{"id":"mine"}]`, "Weekly", "Rurdesk (project_id: 1)", "a report please", "Here it is.", "make it wider",
		"`get_report_guide`", "`message_kind=report_draft`", "`message_kind=report_reply`", "oldest messages were left out", "task_id: 123",
	} {
		if !strings.Contains(prompt, want) {
			t.Errorf("the prompt lacks %q", want)
		}
	}
	for _, unwanted := range []string{"task_draft", "chat_reply", "working on issue", "## Code"} {
		if strings.Contains(prompt, unwanted) {
			t.Errorf("the prompt holds %q", unwanted)
		}
	}
	if _, err := RenderPrompt(Task{IdTask: 1, Stage: StageReport}); err == nil {
		t.Error("a report turn without its report rendered a prompt")
	}
}

func TestRunStage_Report_RunsInAScratchDirWithoutARepo(t *testing.T) {
	_, trackerURL := newChatTracker(t)
	cfg := &Config{WebhookSecret: testWebhookSecret, TrackerAPIUrl: trackerURL, WorkspaceBase: filepath.Join(t.TempDir(), "never-created")}
	agent := &workspaceRecordingAgent{workspace: make(chan string, 1), entries: make(chan int, 1)}

	NewOrchestrator(cfg, agent, NewTrackerClient(cfg), NewState("")).runStage(reportTask())

	select {
	case workspace := <-agent.workspace:
		if workspace == "" || !isMissing(workspace) {
			t.Errorf("workspace = %q, want a scratch directory that is gone afterwards", workspace)
		}
	default:
		t.Fatal("the agent never ran")
	}
	if !isMissing(cfg.WorkspaceBase) {
		t.Error("a report turn touched the repo workspace")
	}
}

func TestIsConversation(t *testing.T) {
	for _, stage := range agentStages {
		task := Task{Stage: stage, IdRun: 500, IdTask: 7, Repo: AgentRunGitRepo{Token: "git-token"}}
		want := stage == StageChat || stage == StageReport
		if task.IsConversation() != want {
			t.Errorf("%s: IsConversation = %v, want %v", stage, !want, want)
		}
		if hasToken := task.AgentGitToken() != ""; hasToken == want {
			t.Errorf("%s: the agent has a git token: %v", stage, hasToken)
		}
	}
	first, second := reportTask(), reportTask()
	second.IdTask++
	if TaskSessionUUID(first) == TaskSessionUUID(second) {
		t.Error("two report turns share a session id")
	}
}

func TestReportConstantsMirrorAPI(t *testing.T) {
	for got, want := range map[string]string{StageReport: "report", ReportMessageKindReply: "report_reply", ReportMessageKindDraft: "report_draft"} {
		if got != want {
			t.Errorf("report constant drift: got %q want %q", got, want)
		}
	}
}
