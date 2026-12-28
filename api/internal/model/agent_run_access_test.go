package model

import (
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/stretchr/testify/assert"
)

func TestRunViewer_Access(t *testing.T) {
	id := func(v int64) *int64 { return &v }
	member := RunViewer{IdUser: 7, IdsProject: []int64{1, 2}}

	tests := []struct {
		name    string
		viewer  RunViewer
		subject RunSubject
		want    RunAccess
	}{
		{"issue run in a visible project", member, RunSubject{Kind: constants.RunKindIssue, IdProject: id(1)}, RunAccessFull},
		{"issue run in a hidden project", member, RunSubject{Kind: constants.RunKindIssue, IdProject: id(3)}, RunAccessBusy},
		{"issue run without a project", member, RunSubject{Kind: constants.RunKindIssue}, RunAccessBusy},
		{"release notes run in a visible project", member, RunSubject{Kind: constants.RunKindReleaseNotes, IdProject: id(2)}, RunAccessFull},
		{"release notes run in a hidden project", member, RunSubject{Kind: constants.RunKindReleaseNotes, IdProject: id(3)}, RunAccessBusy},
		{"chat of the viewer", member, RunSubject{Kind: constants.RunKindChat, IdProject: id(3), IdOwner: id(7)}, RunAccessFull},
		{"chat of the viewer without a project", member, RunSubject{Kind: constants.RunKindChat, IdOwner: id(7)}, RunAccessFull},
		{"chat of somebody else in a visible project", member, RunSubject{Kind: constants.RunKindChat, IdProject: id(1), IdOwner: id(8)}, RunAccessBusy},
		{"chat of somebody else without a project", member, RunSubject{Kind: constants.RunKindChat, IdOwner: id(8)}, RunAccessBusy},
		{"chat without an owner", member, RunSubject{Kind: constants.RunKindChat, IdProject: id(1)}, RunAccessBusy},
		{"chat for a viewer without identity", RunViewer{IdsProject: []int64{1}}, RunSubject{Kind: constants.RunKindChat, IdProject: id(1), IdOwner: id(8)}, RunAccessBusy},
		{"chat with owner 0 for a viewer without identity", RunViewer{IdsProject: []int64{1}}, RunSubject{Kind: constants.RunKindChat, IdProject: id(1), IdOwner: id(0)}, RunAccessBusy},
		{"chat without an owner for a viewer without identity", RunViewer{IdsProject: []int64{1}}, RunSubject{Kind: constants.RunKindChat, IdProject: id(1)}, RunAccessBusy},
		{"issue run for a viewer without identity", RunViewer{IdsProject: []int64{1}}, RunSubject{Kind: constants.RunKindIssue, IdProject: id(1)}, RunAccessFull},
		{"issue run for a viewer without projects", RunViewer{IdUser: 7}, RunSubject{Kind: constants.RunKindIssue, IdProject: id(1)}, RunAccessBusy},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, tt.viewer.Access(tt.subject))
		})
	}
}
