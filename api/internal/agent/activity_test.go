package agent

import (
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/assert"
)

func TestActivityType(t *testing.T) {
	tests := []struct {
		name   string
		from   string
		to     string
		actor  string
		reason string
		want   string
	}{
		{"scheduler starts a queued run", "queued", "in_progress", "system", "dispatch stage design", "started"},
		{"agent completes a stage", "in_progress", "in_progress", "agent", "complete_stage:output_submitted", "stage_completed"},
		{"late completion of a failed run", "failed", "in_progress", "agent", "complete_stage:reconcile:output_submitted", "stage_completed"},
		{"agent asks", "in_progress", "awaiting_input", "agent", "complete_stage:question_asked", "waiting_answer"},
		{"agent submits a design", "in_progress", "awaiting_approval", "agent", "complete_stage:output_submitted", "waiting_approval"},
		{"person approves", "awaiting_approval", "in_progress", "user", "", "approved"},
		{"agent opens a pull request", "in_progress", "pr_open", "agent", "PR opened", "pr_ready"},
		{"pull request is merged", "pr_open", "done", "system", "merged", "pr_merged"},
		{"release notes are done", "in_progress", "done", "agent", "complete_stage:output_submitted", "done"},
		{"pull request is closed", "pr_open", "failed", "system", "closed", "pr_closed"},
		{"stage fails", "in_progress", "failed", "system", "gateway: boom", "failed"},
		{"person cancels", "awaiting_approval", "cancelled", "user", "", "cancelled"},
		{"person cancels an open pull request", "pr_open", "cancelled", "user", "", "cancelled"},
		{"person sends feedback", "pr_open", "queued", "user", "feedback_sent", "feedback_sent"},
		{"person continues a failed run", "failed", "queued", "user", "continue", "queued"},

		{"continue goes back to a pull request", "failed", "pr_open", "user", "continue", "resumed"},
		{"agent assigns the issue again", "cancelled", "pr_open", "agent", "assigned", "resumed"},
		{"late completion opens a pull request", "failed", "pr_open", "agent", "PR opened", "pr_ready"},
		{"continue goes back to a question", "failed", "awaiting_input", "user", "continue", "resumed"},
		{"agent assigns a run that asked", "cancelled", "awaiting_input", "agent", "assigned", "resumed"},
		{"late completion asks", "failed", "awaiting_input", "agent", "complete_stage:reconcile:question_asked", "waiting_answer"},
		{"continue goes back to an approval", "cancelled", "awaiting_approval", "user", "continue", "resumed"},
		{"late completion waits for an approval", "failed", "awaiting_approval", "agent", "complete_stage:reconcile:output_submitted", "waiting_approval"},

		{"former phase names", "planning", "implementing", "system", "", "other"},
		{"system moves a run on", "in_progress", "in_progress", "system", "", "other"},
		{"event without phases", "", "", "system", "", "other"},
	}
	optional := func(value string) *string {
		if value == "" {
			return nil
		}
		return &value
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			event := &model.AgentActivityEvent{
				FromPhase: optional(tt.from), ToPhase: optional(tt.to), ActorType: tt.actor, Reason: optional(tt.reason),
			}
			assert.Equal(t, tt.want, activityType(event))
		})
	}
}
