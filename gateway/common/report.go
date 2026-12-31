package common

import "github.com/bitmaster-sk/rurdesk/gateway/model"

// The complete_stage message kinds of a report turn, mirroring
// api/internal/constants/agent_conversation.go.
const (
	ReportMessageKindReply = "report_reply"
	ReportMessageKindDraft = "report_draft"
)

// ReportContext is what a report turn knows about its report. Definition is the JSON the user has in
// the report editor.
type ReportContext struct {
	ProjectName        string
	Name               string
	Description        string
	Definition         string
	IsHistoryTruncated bool
}

func parseReport(bundle *model.ContextBundle) *ReportContext {
	if bundle.Report == nil {
		return nil
	}
	report := &ReportContext{
		Name:               bundle.Report.Name,
		Description:        bundle.Report.Description,
		Definition:         string(bundle.Report.Definition),
		IsHistoryTruncated: bundle.HistoryTruncated,
	}
	if bundle.Project != nil {
		report.ProjectName = bundle.Project.Name
	}
	return report
}
