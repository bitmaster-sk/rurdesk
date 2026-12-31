package common

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

// StageMarkerEnv must match the variable the rurdesk-guard hooks read.
const StageMarkerEnv = "RURDESK_STAGE_MARKER"

// ResetStageMarker returns the marker path of a task after removing what an earlier attempt left there,
// and a function that removes the marker when the run ends.
func ResetStageMarker(idTask int64) (path string, remove func(), err error) {
	path = filepath.Join(os.TempDir(), fmt.Sprintf("rurdesk-stage-%d.submitted", idTask))
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", nil, fmt.Errorf("clearing stage marker: %w", err)
	}
	return path, func() { _ = os.Remove(path) }, nil
}
