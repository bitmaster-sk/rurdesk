package agent

import (
	"context"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

// ReportRun is the run of a conversation about a report. The agent asks or hands in a new definition;
// it reads the project of the report and has no code.
type ReportRun struct {
	*conversationRun
}

func newReportRun(common *runCommon) *ReportRun {
	return &ReportRun{conversationRun: &conversationRun{runCommon: common, rules: &reportRules{runCommon: common}}}
}

type reportRules struct {
	*runCommon
}

func (r *reportRules) stage() string { return constants.StageReport }

func (r *reportRules) result(body *model.CompleteStageReq) (*turnResult, error) {
	hasDefinition := len(body.Definition) > 0 && string(body.Definition) != "null"
	switch body.MessageKind {
	case constants.ReportMessageKindReply:
		if hasDefinition {
			return nil, errs.ErrBadRequest.WithMessage(fmt.Sprintf("a %s carries no definition; use %s to hand in a report",
				constants.ReportMessageKindReply, constants.ReportMessageKindDraft))
		}
		return &turnResult{kind: constants.ConversationMessageText}, nil
	case constants.ReportMessageKindDraft:
		definition, err := r.reports.CheckDraft(body.Definition)
		if err != nil {
			return nil, err
		}
		return &turnResult{kind: constants.ConversationMessageReportDraft, definition: definition}, nil
	default:
		return nil, errs.ErrBadRequest.WithMessage(fmt.Sprintf("unknown messageKind %q for a report turn, use %s or %s",
			body.MessageKind, constants.ReportMessageKindReply, constants.ReportMessageKindDraft))
	}
}

func (r *reportRules) beginTurn(context.Context, *model.AgentConversation, *model.AgentTask) error {
	return nil
}

func (r *reportRules) repeatTurn(context.Context, *model.AgentTask, *model.AgentTask) error {
	return nil
}

func (r *reportRules) settleTurn(context.Context, *model.AgentConversation, *model.AgentTask) (bool, error) {
	return false, nil
}

func (r *reportRules) dropRequests(context.Context, *model.AgentConversation) error {
	return nil
}

func (r *reportRules) readableProjects(ctx context.Context, conversation *model.AgentConversation) ([]int64, error) {
	report, err := r.conversations.LoadReportOfTurn(ctx, conversation)
	if err != nil || report == nil {
		return []int64{}, err
	}
	return []int64{report.IdProject}, nil
}

// addContext adds the project, the report and what the owner has in the editor.
func (r *reportRules) addContext(ctx context.Context, turn *conversationPayload) error {
	report, err := r.conversations.LoadReportOfTurn(ctx, turn.conversation)
	if err != nil {
		return err
	}
	if report == nil {
		return fmt.Errorf("the report of conversation %d can no longer be edited", turn.conversation.IdConversation)
	}
	definition := report.Definition
	for _, message := range turn.messages {
		if message.Author == constants.ConversationAuthorUser && message.Definition != nil {
			definition = message.Definition
		}
	}
	project, err := r.projectRepo.LoadProject(ctx, report.IdProject)
	if err != nil {
		return fmt.Errorf("loading project: %w", err)
	}
	turn.bundle["project"] = project
	turn.bundle["report"] = map[string]any{
		"idReport":    report.IdReport,
		"name":        report.Name,
		"description": report.Description,
		"definition":  definition,
	}
	return nil
}
