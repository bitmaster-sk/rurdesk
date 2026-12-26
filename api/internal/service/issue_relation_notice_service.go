package service

import (
	"context"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
)

type IssueRelationNoticeService struct {
	members  *ProjectMemberService
	notifier notify.INotifier
}

func NewIssueRelationNoticeService(members *ProjectMemberService, notifier notify.INotifier) *IssueRelationNoticeService {
	return &IssueRelationNoticeService{members: members, notifier: notifier}
}

// Broadcast sends the views of one relation to every member of its project.
func (s *IssueRelationNoticeService) Broadcast(ctx context.Context, action notify.NoticeAction, views []*model.ReadIssueRelationRes) {
	if len(views) == 0 {
		return
	}
	idsUser, err := s.members.LoadMemberIds(ctx, views[0].IdProject)
	// A notice without recipients would reach every session.
	if err != nil || len(idsUser) == 0 {
		return
	}
	s.notifier.Send(&notify.Notice{
		IdsUser: idsUser,
		Subject: notify.SubjectRelation,
		Action:  action,
		Payload: views,
	})
}
