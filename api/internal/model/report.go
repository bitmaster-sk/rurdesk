package model

import (
	"encoding/json"
	"slices"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
)

// ReportCatalog describes everything a report definition may contain.
type ReportCatalog struct {
	Version  int                    `json:"version"`
	Entities []ReportCatalogEntity  `json:"entities"`
	Blocks   []ReportCatalogBlock   `json:"blocks"`
	Controls []ReportCatalogControl `json:"controls"`
	Orders   []string               `json:"orders"`
	Widths   []int                  `json:"widths"`
	Limits   ReportCatalogLimits    `json:"limits"`
}

type ReportCatalogEntity struct {
	Name     string                 `json:"name"`
	Fields   []ReportCatalogField   `json:"fields"`
	Measures []ReportCatalogMeasure `json:"measures"`
	Where    []ReportCatalogWhere   `json:"where"`
}

type ReportCatalogField struct {
	Name    string   `json:"name"`
	Buckets []string `json:"buckets,omitempty"`
}

type ReportCatalogMeasure struct {
	Op    string `json:"op"`
	Field string `json:"field,omitempty"`
	Unit  string `json:"unit,omitempty"`
}

type ReportCatalogWhere struct {
	Key        string `json:"key"`
	Kind       string `json:"kind"`
	IsNullable bool   `json:"isNullable"`
}

type ReportCatalogBlock struct {
	Type      string `json:"type"`
	HasQuery  bool   `json:"hasQuery"`
	MinGroups int    `json:"minGroups"`
	MaxGroups int    `json:"maxGroups"`
}

type ReportCatalogControl struct {
	Name    string              `json:"name"`
	Kind    string              `json:"kind"`
	Targets map[string][]string `json:"targets"`
}

type ReportCatalogLimits struct {
	Filters         int `json:"filters"`
	Blocks          int `json:"blocks"`
	Groups          int `json:"groups"`
	DefaultGroups   int `json:"defaultGroups"`
	Series          int `json:"series"`
	Buckets         int `json:"buckets"`
	Values          int `json:"values"`
	TextLength      int `json:"textLength"`
	DefinitionBytes int `json:"definitionBytes"`
}

// Report is a saved report; a list leaves the definition out.
type Report struct {
	IdReport     int64           `json:"idReport"             db:"id_report"`
	IdProject    int64           `json:"idProject"            db:"id_project"`
	Name         string          `json:"name"                 db:"name"`
	Description  string          `json:"description"          db:"description"`
	Definition   json.RawMessage `json:"definition,omitempty" db:"definition"`
	IsShared     bool            `json:"isShared"             db:"is_shared"`
	CreateBy     int64           `json:"createBy"             db:"create_by"`
	CreateByName string          `json:"createByName"         db:"create_by_name"`
	UpdateAt     time.Time       `json:"updateAt"             db:"update_at"`
}

// EditReportReq is a validated partial edit; nil keeps the stored value.
type EditReportReq struct {
	Name        *string
	Description *string
	Definition  json.RawMessage
	IsShared    *bool
	// UpdateAt allows the edit only when the report has not changed since then.
	UpdateAt *time.Time
}

// ReportTarget says which projects a request reads; exactly one part is set.
type ReportTarget struct {
	IdProject *int64
	Scope     *ReportScope
	IdReport  *int64
}

type ReportFilterOptionsReq struct {
	ReportTarget
	Controls []string
}

// ReportFilterOption is one offered value; which id is set depends on the control.
type ReportFilterOption struct {
	IdUser    int64  `json:"idUser,omitempty"`
	IdProject int64  `json:"idProject,omitempty"`
	Name      string `json:"name"`
	Color     string `json:"color,omitempty"`
}

// ReportQueryReq is a validated query request.
type ReportQueryReq struct {
	ReportTarget
	Tz           string
	Definition   ReportDefinition
	FilterValues map[string]*ReportValue // a nil value lifts the filter
	IdsBlock     []string                // nil means every block
}

type ReportScope struct {
	IsAll      bool
	IdsProject []int64
}

type ReportDefinition struct {
	Filters []ReportFilter
	Blocks  []ReportBlock
}

type ReportFilter struct {
	Id      string
	Targets map[string]string // entity to field
	Default *ReportValue
}

type ReportBlock struct {
	Id      string
	Type    string
	Filters map[string]*string // filter id to another field; nil switches the filter off
	Query   *ReportQuery       // nil for a text block
}

type ReportQuery struct {
	Entity  string
	Measure ReportMeasure
	GroupBy []ReportGroup
	Where   map[string]*ReportValue // by field, not by key
	Limit   int
	Order   string
}

type ReportMeasure struct {
	Op    string
	Field string
}

// IsAdditive tells whether values of several groups add up to the value of their union.
func (m ReportMeasure) IsAdditive() bool {
	return m.Op == constants.ReportOpCount || m.Op == constants.ReportOpSum
}

type ReportGroup struct {
	Field  string
	Bucket string
}

// ReportValue is a condition value; which part is set depends on the kind of the field.
type ReportValue struct {
	Period  *ReportPeriod
	Names   []string
	Ids     []int64
	HasNull bool
	IsTrue  bool
}

// ReportPeriod holds either calendar days, both included, or a rolling window.
type ReportPeriod struct {
	From   *time.Time
	To     *time.Time
	Within time.Duration
}

type ReportQueryRes struct {
	Results []*ReportResult `json:"results"`
	Meta    ReportMeta      `json:"meta"`
}

type ReportMeta struct {
	ProjectsIncluded      []ReportProject `json:"projectsIncluded"`
	ProjectsExcludedCount int             `json:"projectsExcludedCount"`
	IsLimited             bool            `json:"isLimited"`
}

func (m *ReportMeta) IdsProject() []int64 {
	ids := make([]int64, len(m.ProjectsIncluded))
	for i, project := range m.ProjectsIncluded {
		ids[i] = project.IdProject
	}
	return ids
}

type ReportProject struct {
	IdProject int64  `json:"idProject"`
	Name      string `json:"name"`
}

type ReportResult struct {
	Id          string             `json:"id"`
	Status      string             `json:"status"`
	Error       *ReportResultError `json:"error,omitempty"`
	Warnings    []ReportWarning    `json:"warnings"`
	Columns     []ReportColumn     `json:"columns"`
	Rows        []ReportRow        `json:"rows"`
	HasOther    bool               `json:"hasOther"`
	IsTruncated bool               `json:"isTruncated"`
	Coverage    *ReportCoverage    `json:"coverage,omitempty"`
}

// ReportCoverage tells how many of the closed tasks a block could count.
type ReportCoverage struct {
	Counted int64 `json:"counted"`
	Total   int64 `json:"total"`
}

type ReportResultError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type ReportWarning struct {
	Code   string   `json:"code"`
	Values []string `json:"values"`
}

type ReportColumn struct {
	Kind   string `json:"kind"`
	Field  string `json:"field,omitempty"`
	Bucket string `json:"bucket,omitempty"`
	Op     string `json:"op,omitempty"`
}

type ReportRow struct {
	Keys  []ReportKey `json:"keys"`
	Value *float64    `json:"value"`
}

type ReportKey struct {
	Label         string     `json:"label"`
	Ids           []int64    `json:"ids"`
	IsNull        bool       `json:"isNull,omitempty"`
	IsOther       bool       `json:"isOther,omitempty"`
	Color         string     `json:"color,omitempty"`
	From          *time.Time `json:"from,omitempty"`
	To            *time.Time `json:"to,omitempty"`
	IdProject     *int64     `json:"idProject,omitempty"`
	IdIssuePublic *int64     `json:"idIssuePublic,omitempty"`
}

// ReportAggregate is one aggregation over tasks or time entries, with names already resolved to ids.
type ReportAggregate struct {
	Entity     string
	IdsProject []int64
	Issue      LoadIssuesFilter
	Users      []FilterSet  // authors of time entries
	StartAt    FilterPeriod // of time entries
	Measure    ReportMeasure
	Groups     []ReportAggregateGroup
	ShownTags  *FilterSet // limits the groups of the tag field
}

// NeedsClosedTime tells whether the aggregation reads the time a task was closed.
func (a *ReportAggregate) NeedsClosedTime() bool {
	return a.Measure.Field == constants.ReportMeasureLeadTime || a.Measure.Field == constants.ReportMeasureCycleTime ||
		slices.ContainsFunc(a.Groups, func(g ReportAggregateGroup) bool { return g.Field == constants.ReportFieldClosedAt }) ||
		slices.ContainsFunc(a.Issue.Periods, func(p FilterPeriod) bool { return p.Field == constants.ReportFieldClosedAt })
}

type ReportAggregateGroup struct {
	Field string
	// Bounds are the starts of time buckets in UTC plus the end of the last one.
	Bounds         []time.Time
	Limit          int
	IsLabelOrdered bool
}

// Positions after every regular group; a regular one is counted from 1.
const (
	ReportPosOther = 100001
	ReportPosNull  = 100002
)

// ReportCell is one value of an aggregation.
type ReportCell struct {
	Keys  []ReportCellKey // one for each group
	Value *float64
	// IsTruncated is the same in every cell: some groups were left out.
	IsTruncated bool
}

type ReportCellKey struct {
	Pos           int
	Label         *string
	Ids           []int64
	Color         *string
	IdProject     *int64
	IdIssuePublic *int64
}
