package agent

import (
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

// RunTime adds up the finished attempts of a run and tells when the one that runs now started.
func RunTime(attempts []model.TaskAttempt) (elapsedMs int64, runningSince *time.Time) {
	for _, attempt := range attempts {
		if attempt.StartedAt == nil {
			continue
		}
		if attempt.Status == constants.TaskStatusActive {
			runningSince = attempt.StartedAt
			continue
		}
		if attempt.FinishedAt != nil {
			elapsedMs += max(0, attempt.FinishedAt.Sub(*attempt.StartedAt).Milliseconds())
		}
	}
	return elapsedMs, runningSince
}
