package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/rs/zerolog/log"
)

// ConversationReports is what a conversation about a report needs to know about reports.
type ConversationReports interface {
	// LoadEditableReport returns errs.ErrNotFound for a report the user may not see and
	// errs.ErrForbidden for one the user may not edit.
	LoadEditableReport(ctx context.Context, idUser, idReport int64) (*model.Report, error)
	// CheckDefinition checks a definition the way a write does.
	CheckDefinition(definition json.RawMessage) error
	// CheckDraft returns the definition an agent handed in, or an error that names every mistake.
	CheckDraft(raw json.RawMessage) (json.RawMessage, error)
}

// LoadReportConversation returns the user's conversation about a report the user may edit, or nil.
func (s *AgentConversationService) LoadReportConversation(ctx context.Context, owner *model.User, idReport int64) (*model.AgentConversation, error) {
	if _, err := s.reports.LoadEditableReport(ctx, owner.IdUser, idReport); err != nil {
		return nil, err
	}
	return s.repo.LoadConversationByReport(ctx, owner.IdUser, idReport)
}

// CreateReportMessage stores the owner's message with the content of the report editor and queues an
// agent turn for it. Older report content is dropped. It is refused while a turn waits or runs, as the
// content would miss what that turn changes.
func (s *AgentConversationService) CreateReportMessage(ctx context.Context, owner *model.User, idConversation int64, text string, content *model.AgentConversationReportContent) (*model.AgentConversationMessage, error) {
	message, err := s.createMessage(ctx, owner, idConversation, text, content)
	if err != nil {
		return nil, err
	}
	s.notifier.Send(s.MessageNotice(ctx, owner.IdUser, notify.ActionCreate, message))
	return message, nil
}

// RetryReport is Retry of a conversation about a report: the turn gets the current content of the editor.
func (s *AgentConversationService) RetryReport(ctx context.Context, owner *model.User, idConversation int64, content *model.AgentConversationReportContent) error {
	message, err := s.retry(ctx, owner, idConversation, content)
	if err != nil {
		return err
	}
	s.notifier.Send(s.MessageNotice(ctx, owner.IdUser, notify.ActionUpdate, message))
	return nil
}

// SettleDraft records that the owner decided about the report content of the conversation.
func (s *AgentConversationService) SettleDraft(ctx context.Context, owner *model.User, idConversation int64) error {
	isChanged := false
	err := extctx.RunInTx(ctx, s.pool, func(ctx context.Context) error {
		conversation, err := s.loadOwned(ctx, owner, idConversation, true)
		if err != nil {
			return err
		}
		if conversation.IdReport == nil {
			return errs.ErrValidation.WithMessage("the conversation is not about a report")
		}
		if conversation.IsDraftSettled {
			return nil
		}
		isChanged = true
		return s.repo.SetDraftSettled(ctx, idConversation, true)
	})
	if err != nil || !isChanged {
		return err
	}
	s.notifier.Send(&notify.Notice{
		IdsUser: []int64{owner.IdUser},
		Subject: notify.SubjectAgentConversationState,
		Action:  notify.ActionUpdate,
		Payload: &model.AgentConversationStateNotice{
			IdConversation:         idConversation,
			AgentConversationState: s.NoticeState(ctx, idConversation),
		},
	})
	return nil
}

// NotifyDeleted tells the owner's tabs that the conversation about a report is gone.
func (s *AgentConversationService) NotifyDeleted(idOwner, idConversation int64) {
	s.notifier.Send(&notify.Notice{
		IdsUser: []int64{idOwner},
		Subject: notify.SubjectAgentConversationState,
		Action:  notify.ActionDelete,
		Payload: &model.AgentConversationDeletedNotice{IdConversation: idConversation},
	})
}

// checkReportContent requires valid report content in a conversation about a report the owner may
// still edit, and none in a chat.
func (s *AgentConversationService) checkReportContent(ctx context.Context, owner *model.User, conversation *model.AgentConversation, content *model.AgentConversationReportContent) error {
	hasContent := content != nil && (content.Definition != nil || content.ReportUpdateAt != nil)
	if conversation.IdReport == nil {
		if hasContent {
			return errs.ErrValidation.WithMessage("definition and reportUpdateAt belong to a conversation about a report")
		}
		return nil
	}
	if _, err := s.reports.LoadEditableReport(ctx, owner.IdUser, *conversation.IdReport); err != nil {
		return err
	}
	if !hasContent || content.Definition == nil || content.ReportUpdateAt == nil {
		return errs.ErrValidation.WithMessage("definition and reportUpdateAt are required in a conversation about a report")
	}
	return s.reports.CheckDefinition(content.Definition)
}

// refuseReportConversation refuses what only a chat can do.
func refuseReportConversation(conversation *model.AgentConversation) error {
	if conversation.IdReport != nil {
		return errs.ErrValidation.WithMessage("not available in a conversation about a report")
	}
	return nil
}

// reportProject returns the project of a report the owner may edit; idProject may only repeat it.
func (s *AgentConversationService) reportProject(ctx context.Context, owner *model.User, idReport int64, idProject *int64) (*int64, error) {
	report, err := s.reports.LoadEditableReport(ctx, owner.IdUser, idReport)
	if err != nil {
		return nil, err
	}
	if idProject != nil && *idProject != report.IdProject {
		return nil, errs.ErrValidation.WithMessage("the report belongs to another project")
	}
	return &report.IdProject, nil
}

// LoadReportOfTurn returns the report of a conversation when its owner may still edit it and the agent
// may still read its project, else nil.
func (s *AgentConversationService) LoadReportOfTurn(ctx context.Context, conversation *model.AgentConversation) (*model.Report, error) {
	if conversation.IdReport == nil {
		return nil, fmt.Errorf("conversation %d is not about a report", conversation.IdConversation)
	}
	report, err := s.reports.LoadEditableReport(ctx, conversation.IdUser, *conversation.IdReport)
	if errors.Is(err, errs.ErrNotFound) || errors.Is(err, errs.ErrForbidden) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !s.acl.CanReadProject(ctx, conversation.IdUserAgent, report.IdProject) {
		return nil, nil
	}
	return report, nil
}

// MessageNotice tells the owner about a new message, or about new report content of one.
func (s *AgentConversationService) MessageNotice(ctx context.Context, idOwner int64, action notify.NoticeAction, message *model.AgentConversationMessage) *notify.Notice {
	source := ""
	if message.Author == constants.ConversationAuthorAgent {
		source = "agent"
	}
	return &notify.Notice{
		IdsUser: []int64{idOwner},
		Subject: notify.SubjectAgentConversation,
		Action:  action,
		Payload: &model.AgentConversationMessageNotice{
			AgentConversationMessage: message,
			AgentConversationState:   s.NoticeState(ctx, message.IdConversation),
		},
		Source: source,
	}
}

// NoticeState returns nil when the state cannot be loaded; the notice then goes out without it.
func (s *AgentConversationService) NoticeState(ctx context.Context, idConversation int64) *model.AgentConversationState {
	state, err := s.LoadState(ctx, idConversation)
	if err != nil {
		log.Warn().Err(err).Int64("idConversation", idConversation).Msg("loading the state of a conversation for a notice")
		return nil
	}
	return state
}
