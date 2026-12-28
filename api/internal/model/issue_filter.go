package model

import (
	"net/url"
	"strconv"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/urlutil"
)

const issueFilterMaxLimit = 200

// LoadIssuesFilter selects tasks; a task must meet every condition.
type LoadIssuesFilter struct {
	IdProject           int64
	IdsIssue            []int64
	Sets                []FilterSet
	Periods             []FilterPeriod
	IsFinal             *bool
	Title               string
	Search              *string // full-text search via tsvector (takes precedence over Title)
	Limit               *int64  // max rows; nil = no LIMIT
	Offset              *int64
	Cursor              *string // keyset pagination cursor (opaque); takes precedence over Offset
	Order               *Order
	IncludeCustomFields bool
}

// FilterSet holds for a row with any of the ids, or without a value when HasNull; an empty set matches nothing.
type FilterSet struct {
	Field   string
	Ids     []int64
	HasNull bool
}

// FilterPeriod includes both ends; a zero end is open. Within is a window that ends now and replaces From.
type FilterPeriod struct {
	Field  string
	From   time.Time
	To     time.Time
	Within time.Duration
}

// NewLoadIssuesFilter reads the filter from query params. Errors only on
// a malformed *Within — a silently dropped window would widen the result set.
func NewLoadIssuesFilter(idProject int64, query url.Values) (*LoadIssuesFilter, error) {
	periods, err := issuePeriodsFromQuery(query)
	if err != nil {
		return nil, err
	}
	f := &LoadIssuesFilter{
		IdProject:           idProject,
		Sets:                issueSetsFromQuery(query),
		Periods:             periods,
		Title:               query.Get("title"),
		IncludeCustomFields: query.Get("includeCustomFields") == "true",
	}
	if query.Get("excludeFinalStates") == "true" {
		isFinal := false
		f.IsFinal = &isFinal
	}
	if search := query.Get("search"); search != "" {
		f.Search = &search
	}
	if column := query.Get("orderColumn"); column != "" {
		f.Order = &Order{Column: column, Direction: query.Get("orderDirection")}
	}
	if limit, err := strconv.ParseInt(query.Get("limit"), 10, 64); err == nil && limit > 0 {
		limit = min(limit, issueFilterMaxLimit)
		f.Limit = &limit
	}
	if offset, err := strconv.ParseInt(query.Get("offset"), 10, 64); err == nil && offset >= 0 {
		f.Offset = &offset
	}
	if cursor := query.Get("cursor"); cursor != "" {
		f.Cursor = &cursor
	}
	return f, nil
}

func issueSetsFromQuery(query url.Values) []FilterSet {
	var sets []FilterSet
	for _, param := range []struct{ field, ids, unset string }{
		{constants.IssueFieldSeverity, "idsSeverity", "severityUnset"},
		{constants.IssueFieldIssueType, "idsIssueType", "issueTypeUnset"},
		{constants.IssueFieldState, "idsState", "stateUnset"},
		{constants.IssueFieldAssignee, "idsAssignedTo", "assignedToUnset"},
		{constants.IssueFieldTag, "idsTag", "tagUnset"},
		{constants.IssueFieldIdPublic, "idsIssuePublic", ""},
	} {
		// The flag only widens a list: without ids the field stays unrestricted.
		if ids := urlutil.ParseInt64Array(query, param.ids); len(ids) > 0 {
			sets = append(sets, FilterSet{Field: param.field, Ids: ids, HasNull: query.Get(param.unset) == "true"})
		}
	}
	for _, param := range []struct{ field, isNull string }{
		{constants.IssueFieldAssignee, "assignedToNull"},
		{constants.IssueFieldScheduledAt, "scheduledAtUnset"},
		{constants.IssueFieldSprint, "sprintUnset"},
	} {
		if query.Get(param.isNull) == "true" {
			sets = append(sets, FilterSet{Field: param.field, HasNull: true})
		}
	}
	// sprintUnset wins over idSprint.
	if id, err := strconv.ParseInt(query.Get("idSprint"), 10, 64); err == nil && query.Get("sprintUnset") != "true" {
		sets = append(sets, FilterSet{Field: constants.IssueFieldSprint, Ids: []int64{id}})
	}
	return sets
}

func issuePeriodsFromQuery(query url.Values) ([]FilterPeriod, error) {
	var periods []FilterPeriod
	for _, param := range []struct{ field, from, to, within string }{
		{constants.IssueFieldScheduledAt, "scheduledAtFrom", "scheduledAtTo", ""},
		{constants.IssueFieldCreatedAt, "createAtFrom", "createAtTo", "createAtWithin"},
		{constants.IssueFieldUpdatedAt, "updateAtFrom", "updateAtTo", "updateAtWithin"},
	} {
		period := FilterPeriod{Field: param.field}
		if from, err := time.Parse(time.RFC3339, query.Get(param.from)); err == nil {
			period.From = from
		}
		if to, err := time.Parse(time.RFC3339, query.Get(param.to)); err == nil {
			period.To = to
		}
		if raw := query.Get(param.within); raw != "" {
			within, err := urlutil.ParsePositiveDuration(raw)
			if err != nil {
				return nil, errs.ErrInvalidWithin
			}
			period.Within = within
		}
		periods = append(periods, period)
	}
	return periods, nil
}
