package repository

import (
	"fmt"
	"strings"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

var issueFilterColumns = map[string]string{
	constants.IssueFieldIdPublic:    "iss.id_issue_public",
	constants.IssueFieldState:       "iss.id_state",
	constants.IssueFieldSeverity:    "iss.id_severity",
	constants.IssueFieldIssueType:   "iss.id_issue_type",
	constants.IssueFieldAssignee:    "iss.assigned_to",
	constants.IssueFieldAuthor:      "iss.create_by",
	constants.IssueFieldSprint:      "iss.id_sprint",
	constants.IssueFieldCreatedAt:   "iss.create_at",
	constants.IssueFieldUpdatedAt:   "iss.update_at",
	constants.IssueFieldClosedAt:    "iss.closed_at",
	constants.IssueFieldScheduledAt: "iss.scheduled_at",
}

const (
	issueFinalCondition = "EXISTS (SELECT 1 FROM issues.state s WHERE s.id_state = iss.id_state AND s.final = TRUE)"
	issueTagSource      = "SELECT 1 FROM issues.issue_tag itg WHERE itg.id_issue = iss.id_issue"
)

// issueFilterBuilder collects a statement over tasks with its arguments; the tasks must have the alias iss.
type issueFilterBuilder struct {
	sb   strings.Builder
	args []any
}

func (b *issueFilterBuilder) arg(value any) string {
	b.args = append(b.args, value)
	return fmt.Sprintf("$%d", len(b.args))
}

func (b *issueFilterBuilder) writef(format string, args ...any) {
	fmt.Fprintf(&b.sb, format, args...)
}

// writeFilter appends every condition of the filter except the project, which the caller writes before it.
func (b *issueFilterBuilder) writeFilter(f *model.LoadIssuesFilter) error {
	for _, set := range f.Sets {
		if set.Field == constants.IssueFieldTag {
			b.writeSet(set, func(ids string) string { return "EXISTS (" + issueTagSource + " AND itg.id_tag = ANY(" + ids + "))" }, "NOT EXISTS ("+issueTagSource+")")
			continue
		}
		column, isKnown := issueFilterColumns[set.Field]
		if !isKnown {
			return fmt.Errorf("no SQL for task field %q", set.Field)
		}
		b.writeColumnSet(column, set)
	}
	for _, period := range f.Periods {
		column, isKnown := issueFilterColumns[period.Field]
		if !isKnown {
			return fmt.Errorf("no SQL for task field %q", period.Field)
		}
		b.writePeriod(column, period)
		// The time of closing stays on a task whose state is no longer final.
		if period.Field == constants.IssueFieldClosedAt {
			b.writef("AND %s ", issueFinalCondition)
		}
	}
	if f.IsFinal != nil {
		if *f.IsFinal {
			b.writef("AND %s ", issueFinalCondition)
		} else {
			b.writef("AND NOT %s ", issueFinalCondition)
		}
	}
	if f.Search != nil {
		b.writef("AND to_tsvector('english', coalesce(iss.title, '') || ' ' || coalesce(iss.description, '')) @@ plainto_tsquery('english', %s) ", b.arg(*f.Search))
	} else if f.Title != "" {
		b.writef("AND iss.title ILIKE %s ", b.arg("%"+f.Title+"%"))
	}
	return nil
}

func (b *issueFilterBuilder) writeColumnSet(column string, set model.FilterSet) {
	b.writeSet(set, func(ids string) string { return column + " = ANY(" + ids + ")" }, column+" IS NULL")
}

func (b *issueFilterBuilder) writeSet(set model.FilterSet, matchIds func(ids string) string, matchNull string) {
	alternatives := []string{}
	if len(set.Ids) > 0 {
		alternatives = append(alternatives, matchIds(b.arg(set.Ids)))
	}
	if set.HasNull {
		alternatives = append(alternatives, matchNull)
	}
	if len(alternatives) == 0 {
		alternatives = append(alternatives, "FALSE")
	}
	b.writef("AND (%s) ", strings.Join(alternatives, " OR "))
}

func (b *issueFilterBuilder) writePeriod(column string, period model.FilterPeriod) {
	if !period.From.IsZero() {
		b.writef("AND %s >= %s ", column, b.arg(period.From))
	}
	if !period.To.IsZero() {
		b.writef("AND %s <= %s ", column, b.arg(period.To))
	}
}
