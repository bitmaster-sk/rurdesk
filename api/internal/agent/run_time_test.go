package agent

import (
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/assert"
)

func TestRunTime(t *testing.T) {
	start := time.Date(2026, 12, 28, 10, 0, 0, 0, time.UTC)
	at := func(minutes int) *time.Time {
		v := start.Add(time.Duration(minutes) * time.Minute)
		return &v
	}
	attempt := func(status string, startedAt, finishedAt *time.Time) model.TaskAttempt {
		return model.TaskAttempt{Status: status, StartedAt: startedAt, FinishedAt: finishedAt}
	}
	minutes := func(n int64) int64 { return n * 60_000 }

	tests := []struct {
		name        string
		attempts    []model.TaskAttempt
		wantElapsed int64
		wantRunning *time.Time
	}{
		{name: "no attempts"},
		{
			name: "completed, failed and cancelled attempts add up without the gaps between them",
			attempts: []model.TaskAttempt{
				attempt(constants.TaskStatusCompleted, at(0), at(2)),
				attempt(constants.TaskStatusFailed, at(10), at(13)),
				attempt(constants.TaskStatusCancelled, at(60), at(65)),
			},
			wantElapsed: minutes(10),
		},
		{
			name: "an active attempt runs since its start and adds nothing yet",
			attempts: []model.TaskAttempt{
				attempt(constants.TaskStatusCompleted, at(0), at(2)),
				attempt(constants.TaskStatusActive, at(5), nil),
			},
			wantElapsed: minutes(2),
			wantRunning: at(5),
		},
		{
			name:     "an attempt cancelled before its start",
			attempts: []model.TaskAttempt{attempt(constants.TaskStatusCancelled, nil, at(5))},
		},
		{
			name:     "a pending attempt",
			attempts: []model.TaskAttempt{attempt(constants.TaskStatusPending, nil, nil)},
		},
		{
			name:     "an end before the start",
			attempts: []model.TaskAttempt{attempt(constants.TaskStatusCompleted, at(5), at(3))},
		},
		{
			name:     "a finished attempt without an end",
			attempts: []model.TaskAttempt{attempt(constants.TaskStatusCompleted, at(5), nil)},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			elapsedMs, runningSince := RunTime(tt.attempts)

			assert.Equal(t, tt.wantElapsed, elapsedMs)
			assert.Equal(t, tt.wantRunning, runningSince)
		})
	}
}
