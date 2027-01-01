package agent

import (
	"encoding/json"
	"sort"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

// Stage note tokens the client maps to i18n strings — not display text.
// Empty means no note.
const (
	stageNoteNoClarifications = "no_clarifications"
	stageNoteSubmitted        = "submitted"
	stageNotePrOpened         = "pr_opened"
)

// BuildRunSnapshot assembles the payload the client renders — run, events,
// and derived stage timeline. Shared by GET endpoints and the websocket
// broadcast so they never diverge.
func BuildRunSnapshot(run *model.AgentRun, events []*model.AgentRunEvent, tasks []*model.AgentTask, idAssignee *int64) *model.AgentRunWithEvents {
	snapshot := &model.AgentRunWithEvents{
		AgentRun:        *run,
		Events:          events,
		Stages:          BuildStageProgress(run, tasks, events),
		IsParked:        IsParked(run, idAssignee),
		IsAgentAssigned: idAssignee != nil && *idAssignee == run.IdUserAgent,
	}
	if completed := LatestCompletedTask(tasks); completed != nil {
		idMessageSeen := IdMessageSeen(completed)
		snapshot.IdMessageSeen = &idMessageSeen
	}
	return snapshot
}

// An open PR waits for a merge, not for the agent, so it never counts as parked.
func IsParked(run *model.AgentRun, idAssignee *int64) bool {
	if constants.TerminalPhases[run.Phase] || run.Phase == constants.PhasePrOpen {
		return false
	}
	return idAssignee == nil || *idAssignee != run.IdUserAgent
}

// BuildStageProgress derives the timeline stepper rows from the run's stage
// plan, tasks (one per attempt), and events (approval waypoints). Robust
// under retries/revisions since stage identity comes from task rows, not
// counted phase transitions.
func BuildStageProgress(run *model.AgentRun, tasks []*model.AgentTask, events []*model.AgentRunEvent) []model.AgentStageProgress {
	stages := stagePlanEntries(run)

	// Latest attempt per stage wins (highest attempt_no, then newest).
	latestByStage := make(map[string]*model.AgentTask, len(stages))
	for _, t := range tasks {
		cur, ok := latestByStage[t.Stage]
		if !ok || t.AttemptNo > cur.AttemptNo ||
			(t.AttemptNo == cur.AttemptNo && t.CreatedAt.After(cur.CreatedAt)) {
			latestByStage[t.Stage] = t
		}
	}

	usageByStage := stageUsage(tasks)
	approvals := userApprovalsChronological(events)
	fallbackFromByTask := modelFallbacksByTask(events)

	out := make([]model.AgentStageProgress, 0, len(stages))
	approvalIdx := 0
	for _, entry := range stages {
		prog := model.AgentStageProgress{Stage: entry.Name}

		if entry.Skip {
			prog.Status = "skipped"
			out = append(out, prog)
			continue
		}

		usage := usageByStage[entry.Name]
		prog.Attempts = usage.Attempts
		prog.TokensUsed = usage.TokensUsed
		prog.ToolCallsCount = usage.ToolCallsCount
		prog.DurationMs = usage.DurationMs
		prog.InputTokens = usage.InputTokens
		prog.OutputTokens = usage.OutputTokens
		prog.CacheReadTokens = usage.CacheReadTokens
		prog.CacheWriteTokens = usage.CacheWriteTokens
		prog.CostUsd = usage.CostUsd
		prog.CostEstimated = usage.CostEstimated

		task := latestByStage[entry.Name]
		if task == nil {
			prog.Status = "pending"
			out = append(out, prog)
			continue
		}

		prog.AttemptNo = task.AttemptNo
		prog.IdUserAgent = task.IdUserAgent
		prog.IdResultMessage = task.IdResultMessage
		prog.ThinkingTail = task.ThinkingTail
		prog.HasThinking = task.HasThinking
		prog.Model = task.Model
		prog.MaxTurns = task.MaxTurns
		prog.Effort = task.Effort
		prog.ModelFallbackFrom = fallbackFromByTask[task.IdTask]
		switch task.Status {
		case constants.TaskStatusActive, constants.TaskStatusPending:
			prog.Status = "active"
			prog.At = task.StartedAt
			if prog.At == nil {
				at := task.CreatedAt
				prog.At = &at
			}
		case constants.TaskStatusFailed:
			prog.Status = "failed"
			prog.At = task.FinishedAt
			prog.ErrorReason = task.ErrorReason
			prog.ErrorDetail = task.ErrorDetail
		case constants.TaskStatusCancelled:
			// A cancelled attempt isn't progress — show pending so a
			// subsequent Continue/Restart reads naturally.
			prog.Status = "pending"
		case constants.TaskStatusCompleted:
			prog.Status = "done"
			prog.At = task.FinishedAt
			prog.Note = completedNote(run, entry.Name, task)
			if isApprovable(entry.Name) {
				if approvalIdx < len(approvals) {
					at := approvals[approvalIdx]
					prog.ApprovedAt = &at
					approvalIdx++
				} else if run.Phase == constants.PhaseAwaitingApproval {
					prog.Status = "awaiting_approval"
				}
			}
		}
		out = append(out, prog)
	}
	return out
}

// stagePlanEntries reads the run's stage plan, falling back to the canonical
// definition order when the column is empty or unparseable.
func stagePlanEntries(run *model.AgentRun) []model.AgentStagePlanEntry {
	var plan model.AgentStagePlan
	if len(run.StagePlan) > 0 {
		_ = json.Unmarshal(run.StagePlan, &plan)
	}
	if len(plan.Stages) > 0 {
		return plan.Stages
	}
	entries := make([]model.AgentStagePlanEntry, 0, len(constants.StageDefinitions))
	for _, d := range constants.StageDefinitions {
		entries = append(entries, model.AgentStagePlanEntry{Name: d.Name, Skippable: d.Skippable})
	}
	return entries
}

func stageUsage(tasks []*model.AgentTask) map[string]model.AgentStageProgress {
	byStage := map[string]model.AgentStageProgress{}
	for _, task := range tasks {
		usage := byStage[task.Stage]
		usage.Attempts++
		usage.TokensUsed += intOrZero(task.TokensUsed)
		usage.ToolCallsCount += intOrZero(task.ToolCallsCount)
		usage.DurationMs += intOrZero(task.DurationMs)
		usage.InputTokens += intOrZero(task.InputTokens)
		usage.OutputTokens += intOrZero(task.OutputTokens)
		usage.CacheReadTokens += intOrZero(task.CacheReadTokens)
		usage.CacheWriteTokens += intOrZero(task.CacheWriteTokens)
		if task.CostUsd != nil {
			if usage.CostUsd == nil {
				usage.CostUsd = new(float64)
			}
			*usage.CostUsd += *task.CostUsd
		}
		if task.CostEstimated {
			usage.CostEstimated = true
		}
		byStage[task.Stage] = usage
	}
	return byStage
}

func intOrZero(value *int) int {
	if value == nil {
		return 0
	}
	return *value
}

func userApprovalsChronological(events []*model.AgentRunEvent) []time.Time {
	var approvals []time.Time
	for _, e := range events {
		if e.ActorType == constants.ActorTypeUser && e.Reason != nil && *e.Reason == constants.RunEventApproved {
			approvals = append(approvals, e.CreatedAt)
		}
	}
	sort.Slice(approvals, func(i, j int) bool { return approvals[i].Before(approvals[j]) })
	return approvals
}

func modelFallbacksByTask(events []*model.AgentRunEvent) map[int64]*string {
	byTask := map[int64]*string{}
	for _, event := range events {
		if event.Reason == nil || *event.Reason != constants.RunEventModelFallback {
			continue
		}
		var fallback model.ModelFallbackPayload
		if err := json.Unmarshal(event.Payload, &fallback); err != nil {
			continue
		}
		byTask[fallback.IdTask] = &fallback.Requested
	}
	return byTask
}

func isApprovable(stage string) bool {
	return stage == constants.StageDesign || stage == constants.StageImplementationPlan
}

func completedNote(run *model.AgentRun, stage string, task *model.AgentTask) string {
	switch stage {
	case constants.StageBrainstorming:
		if task.IdResultMessage == nil {
			return stageNoteNoClarifications
		}
		return ""
	case constants.StageDesign, constants.StageImplementationPlan:
		return stageNoteSubmitted
	case constants.StageImplementation:
		// An attempt can end as a review reply, which pushes nothing.
		if run.PrId == nil || *run.PrId == "" {
			return ""
		}
		return stageNotePrOpened
	default:
		return ""
	}
}
