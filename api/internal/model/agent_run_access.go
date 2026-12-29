package model

import (
	"slices"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
)

type RunAccess int

const (
	// RunAccessBusy lets the viewer learn only how the run affects the state of the agent, not what it is.
	RunAccessBusy RunAccess = iota
	RunAccessFull
)

type RunViewer struct {
	IdUser     int64
	IdsProject []int64
}

type RunSubject struct {
	Kind      string
	IdProject *int64
	// IdOwner is the user a private run belongs to.
	IdOwner *int64
}

// Access tells how much of a run the viewer may see.
func (v RunViewer) Access(run RunSubject) RunAccess {
	if constants.IsPrivateRunKind(run.Kind) {
		if v.IdUser != 0 && run.IdOwner != nil && *run.IdOwner == v.IdUser {
			return RunAccessFull
		}
		return RunAccessBusy
	}
	if run.IdProject != nil && slices.Contains(v.IdsProject, *run.IdProject) {
		return RunAccessFull
	}
	return RunAccessBusy
}
