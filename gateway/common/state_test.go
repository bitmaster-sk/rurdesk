package common

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestState_SurvivesARestartInItsDirectory(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "state")
	NewState(dir).RecordRunDuration(time.Minute)

	restarted := NewState(dir)

	if got := restarted.data.RunDurations; len(got) != 1 || got[0] != time.Minute {
		t.Errorf("run durations after a restart = %v, want one minute", got)
	}
}

func TestState_WithoutADirectoryWritesNothing(t *testing.T) {
	t.Chdir(t.TempDir())

	NewState("").RecordRunDuration(time.Minute)

	if entries, err := os.ReadDir("."); err != nil || len(entries) != 0 {
		t.Errorf("files written = %v (%v), want none", entries, err)
	}
}
