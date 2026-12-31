package common

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

// agentStages are the stages the gateway starts an agent for.
var agentStages = []string{
	StageBrainstorming, StageDesign, StageImplementationPlan, StageImplementation, StageReleaseNotes, StageChat, StageReport,
}

func runTokenTask(repo AgentRunGitRepo, stage string) Task {
	task := Task{Repo: repo, IdTask: 100, IdRun: 500, IdUserAgent: 1, IdIssue: 300, Stage: stage, AttemptNo: 1, RunToken: testRunToken}
	if stage == StageChat {
		task.Chat = &ChatContext{IdConversation: 9, Mode: ChatModeReply}
	}
	if stage == StageReport {
		task.Report = &ReportContext{Name: "Weekly"}
	}
	return task
}

func TestRunStage_FailsWithoutRunToken(t *testing.T) {
	for _, stage := range agentStages {
		t.Run(stage, func(t *testing.T) {
			agent := &recordingAgent{}
			orchestrator, tracker, repo, _ := chatTestOrchestrator(t, agent)
			task := runTokenTask(repo, stage)
			task.RunToken = ""

			orchestrator.runStage(task)

			if len(agent.ran()) != 0 {
				t.Fatal("a stage without its run token ran the agent")
			}
			body := tracker.body("/agent/task/100/complete")
			if body == nil || body["outcome"] != OutcomeErrored || body["errorReason"] != ErrCodeTrackerMissingRunToken {
				t.Errorf("complete = %v, want errored with %s", body, ErrCodeTrackerMissingRunToken)
			}
		})
	}
}

func TestRunStage_GivesTheAgentItsRunToken(t *testing.T) {
	for _, stage := range agentStages {
		t.Run(stage, func(t *testing.T) {
			agent := &recordingAgent{}
			orchestrator, _, repo, _ := chatTestOrchestrator(t, agent)

			orchestrator.runStage(runTokenTask(repo, stage))

			ran := agent.ran()
			if len(ran) != 1 || ran[0].RunToken != testRunToken {
				t.Errorf("ran = %+v, want one task with the run token", ran)
			}
		})
	}
}

type leakingAgent struct{}

func (leakingAgent) Run(_ context.Context, task Task) (RunStats, error) {
	return RunStats{}, fmt.Errorf("mcp said: bad token %s", task.RunToken)
}

func (leakingAgent) Cancel(_ context.Context, _ RunID) error { return nil }

func TestRunStage_RedactsTheRunToken(t *testing.T) {
	for _, stage := range agentStages {
		t.Run(stage, func(t *testing.T) {
			orchestrator, tracker, repo, _ := chatTestOrchestrator(t, leakingAgent{})

			orchestrator.runStage(runTokenTask(repo, stage))

			body := tracker.body("/agent/task/100/complete")
			if body == nil {
				t.Fatal("the failed stage was not reported")
			}
			detail, _ := body["errorDetail"].(string)
			if strings.Contains(detail, testRunToken) || !strings.Contains(detail, "***") {
				t.Errorf("errorDetail = %q, want the run token masked", detail)
			}
		})
	}
}

// Pickup starts no agent, so it needs no token.
func TestHandleEvent_PickupNeedsNoRunToken(t *testing.T) {
	orchestrator, tracker, _, _ := chatTestOrchestrator(t, &recordingAgent{})

	if err := orchestrator.HandleEvent(unmarshalEvent(t, `{"idRun": 42, "payload": {"idTask": 100, "stage": "pickup", "attemptNo": 1}}`)); err != nil {
		t.Fatalf("HandleEvent: %v", err)
	}

	deadline := time.Now().Add(2 * time.Second)
	for tracker.body("/agent/task/100/complete") == nil && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if body := tracker.body("/agent/task/100/complete"); body == nil || body["outcome"] != OutcomeNoActionNeeded {
		t.Errorf("complete = %v, want %s", body, OutcomeNoActionNeeded)
	}
}

func TestParseStageExecutePayload_CarriesTheRunToken(t *testing.T) {
	for _, stage := range agentStages {
		t.Run(stage, func(t *testing.T) {
			task, err := parseStageExecutePayload(unmarshalEvent(t, fmt.Sprintf(
				`{"idRun": 42, "payload": {"idTask": 123, "stage": %q, "attemptNo": 1, "runToken": %q}}`, stage, testRunToken)))
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if task.RunToken != testRunToken {
				t.Errorf("RunToken = %q, want the run token", task.RunToken)
			}
		})
	}
}
