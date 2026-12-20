package model

import (
	"time"

	"github.com/google/uuid"
)

type AttachmentScope struct {
	IdIssue   *int64 `json:"idIssue"   db:"id_issue"`
	IdProject *int64 `json:"idProject" db:"id_project"`
	IdTeam    *int64 `json:"idTeam"    db:"id_team"`
	IdUserTo  *int64 `json:"idUserTo"  db:"id_user_to"`
	IdSpace   *int64 `json:"idSpace"   db:"id_space"`
}

func AttachmentScopeOf(recipientType MessageRecipientType, idRecipient int64) (AttachmentScope, bool) {
	switch recipientType {
	case TeammateRecipientType:
		return AttachmentScope{IdUserTo: &idRecipient}, true
	case TeamRecipientType:
		return AttachmentScope{IdTeam: &idRecipient}, true
	case ProjectRecipientType:
		return AttachmentScope{IdProject: &idRecipient}, true
	case IssueRecipientType:
		return AttachmentScope{IdIssue: &idRecipient}, true
	default:
		return AttachmentScope{}, false
	}
}

func (s AttachmentScope) Recipient() (MessageRecipientType, int64, bool) {
	switch {
	case s.IdUserTo != nil:
		return TeammateRecipientType, *s.IdUserTo, true
	case s.IdTeam != nil:
		return TeamRecipientType, *s.IdTeam, true
	case s.IdProject != nil:
		return ProjectRecipientType, *s.IdProject, true
	case s.IdIssue != nil:
		return IssueRecipientType, *s.IdIssue, true
	default:
		return 0, 0, false
	}
}

func (s AttachmentScope) HasScope(other AttachmentScope) bool {
	if s.IdSpace != nil || other.IdSpace != nil {
		return s.IdSpace != nil && other.IdSpace != nil && *s.IdSpace == *other.IdSpace
	}
	recipientType, idRecipient, ok := s.Recipient()
	otherType, otherIdRecipient, otherOk := other.Recipient()
	return ok && otherOk && recipientType == otherType && idRecipient == otherIdRecipient
}

// IsTaskOrProjectScope reports whether the scope is a task or a project, not a team, a user or a wiki space.
func (s AttachmentScope) IsTaskOrProjectScope() bool {
	return s.IdIssue != nil || s.IdProject != nil
}

type Attachment struct {
	IdAttachment uuid.UUID `json:"idAttachment" db:"id_attachment"`
	FileName     string    `json:"fileName"     db:"file_name"`
	MimeType     string    `json:"mimeType"     db:"mime_type"`
	Size         int64     `json:"size"         db:"size"`
	AttachmentScope
	CreateBy *int64    `json:"createBy" db:"create_by"`
	CreateAt time.Time `json:"createAt" db:"create_at"`
}

type AttachmentRes struct {
	IdAttachment uuid.UUID `json:"idAttachment"`
	FileName     string    `json:"fileName"`
	MimeType     string    `json:"mimeType"`
	Size         int64     `json:"size"`
}

// AttachmentTempLinkRes is a one-time link. Attachment and LocalName are set on download temp links only.
type AttachmentTempLinkRes struct {
	Path             string         `json:"path"`
	ExpiresInSeconds int            `json:"expiresInSeconds"`
	Attachment       *AttachmentRes `json:"attachment,omitempty"`
	LocalName        string         `json:"localName,omitempty"`
}

type AttachmentUploadedRes struct {
	AttachmentRes
	Markdown string `json:"markdown"`
}

func (a *Attachment) ToRes() AttachmentRes {
	return AttachmentRes{IdAttachment: a.IdAttachment, FileName: a.FileName, MimeType: a.MimeType, Size: a.Size}
}

// IssueAttachment is a row of the join of a task's links with its attachments: one place the task
// links a file from, its description (IdMessage nil) or a comment.
type IssueAttachment struct {
	IdAttachment uuid.UUID `json:"idAttachment" db:"id_attachment"`
	FileName     string    `json:"fileName"     db:"file_name"`
	MimeType     string    `json:"mimeType"     db:"mime_type"`
	Size         int64     `json:"size"         db:"size"`
	CreateBy     *int64    `json:"createBy"     db:"create_by"`
	CreateAt     time.Time `json:"createAt"     db:"create_at"`
	IdMessage    *int64    `json:"idMessage"    db:"id_message"`
}
