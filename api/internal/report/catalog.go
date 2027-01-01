package report

import (
	"slices"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

const (
	kindNames    = "names"
	kindUsers    = "users"
	kindProjects = "projects"
	kindPeriod   = "period"
	kindFlag     = "flag"
)

// conditionField is a field usable in where or as a filter target.
type conditionField struct {
	field       string
	key         string
	kind        string
	control     string // empty when no filter can target the field
	isNullable  bool
	isTrackOnly bool
}

var conditionFields = []conditionField{
	{field: constants.ReportFieldProject, key: "projects", kind: kindProjects, control: "projects"},
	{field: constants.ReportFieldState, key: "states", kind: kindNames, control: "states", isNullable: true},
	{field: constants.ReportFieldSeverity, key: "severities", kind: kindNames, control: "severities", isNullable: true},
	{field: constants.ReportFieldIssueType, key: "issueTypes", kind: kindNames, control: "issueTypes", isNullable: true},
	{field: constants.ReportFieldTag, key: "tags", kind: kindNames, control: "tags", isNullable: true},
	{field: constants.ReportFieldSprint, key: "sprints", kind: kindNames, isNullable: true},
	{field: constants.ReportFieldAssignee, key: "assignees", kind: kindUsers, control: "users", isNullable: true},
	{field: constants.ReportFieldAuthor, key: "authors", kind: kindUsers, control: "users"},
	{field: constants.ReportFieldUser, key: "users", kind: kindUsers, control: "users", isTrackOnly: true},
	{field: constants.ReportFieldIsOpen, key: "isOpen", kind: kindFlag},
	{field: constants.ReportFieldCreatedAt, key: "createdAt", kind: kindPeriod, control: "dateRange"},
	{field: constants.ReportFieldUpdatedAt, key: "updatedAt", kind: kindPeriod, control: "dateRange"},
	{field: constants.ReportFieldClosedAt, key: "closedAt", kind: kindPeriod, control: "dateRange"},
	{field: constants.ReportFieldStartAt, key: "startAt", kind: kindPeriod, control: "dateRange", isTrackOnly: true},
}

func (c conditionField) appliesTo(entity string) bool {
	return !c.isTrackOnly || entity == constants.ReportEntityTrack
}

var entityNames = []string{constants.ReportEntityIssue, constants.ReportEntityTrack}

var groupFields = map[string][]string{
	constants.ReportEntityIssue: {
		constants.ReportFieldProject, constants.ReportFieldState, constants.ReportFieldSeverity,
		constants.ReportFieldIssueType, constants.ReportFieldAssignee, constants.ReportFieldAuthor,
		constants.ReportFieldTag, constants.ReportFieldSprint, constants.ReportFieldIsOpen,
		constants.ReportFieldCreatedAt, constants.ReportFieldUpdatedAt, constants.ReportFieldClosedAt,
	},
	constants.ReportEntityTrack: {
		constants.ReportFieldProject, constants.ReportFieldUser, constants.ReportFieldIssue, constants.ReportFieldStartAt,
	},
}

var entityMeasures = map[string][]model.ReportCatalogMeasure{
	constants.ReportEntityIssue: {
		{Op: constants.ReportOpCount},
		{Op: constants.ReportOpSum, Field: constants.ReportMeasureEstimated, Unit: "seconds"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasureEstimated, Unit: "seconds"},
		{Op: constants.ReportOpSum, Field: constants.ReportMeasureTracked, Unit: "seconds"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasureTracked, Unit: "seconds"},
		{Op: constants.ReportOpSum, Field: constants.ReportMeasurePoints, Unit: "points"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasurePoints, Unit: "points"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasureLeadTime, Unit: "seconds"},
		{Op: constants.ReportOpMedian, Field: constants.ReportMeasureLeadTime, Unit: "seconds"},
		{Op: constants.ReportOpP85, Field: constants.ReportMeasureLeadTime, Unit: "seconds"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasureCycleTime, Unit: "seconds"},
		{Op: constants.ReportOpMedian, Field: constants.ReportMeasureCycleTime, Unit: "seconds"},
		{Op: constants.ReportOpP85, Field: constants.ReportMeasureCycleTime, Unit: "seconds"},
	},
	constants.ReportEntityTrack: {
		{Op: constants.ReportOpCount},
		{Op: constants.ReportOpSum, Field: constants.ReportMeasureTracked, Unit: "seconds"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasureTracked, Unit: "seconds"},
	},
}

var blockTypes = []model.ReportCatalogBlock{
	{Type: constants.ReportBlockNumber, HasQuery: true},
	{Type: "pie", HasQuery: true, MinGroups: 1, MaxGroups: 1},
	{Type: "bar", HasQuery: true, MinGroups: 1, MaxGroups: 2},
	{Type: "line", HasQuery: true, MinGroups: 1, MaxGroups: 2},
	{Type: "table", HasQuery: true, MinGroups: 1, MaxGroups: 2},
	{Type: constants.ReportBlockText},
}

var (
	filterControls = []string{"dateRange", "users", "states", "severities", "issueTypes", "tags", "projects"}
	// optionControls are the controls whose values come from the projects.
	optionControls = filterControls[1:]
	timeBuckets    = []string{constants.ReportBucketDay, constants.ReportBucketWeek, constants.ReportBucketMonth}
	groupOrders    = []string{constants.ReportOrderValue, constants.ReportOrderLabel}
	blockWidths    = []int{3, 4, 6, 8, 12}
)

var timeFields = []string{
	constants.ReportFieldCreatedAt, constants.ReportFieldUpdatedAt, constants.ReportFieldClosedAt, constants.ReportFieldStartAt,
}

func isTimeField(field string) bool {
	return slices.Contains(timeFields, field)
}

func conditionByKey(entity, key string) (conditionField, bool) {
	index := slices.IndexFunc(conditionFields, func(c conditionField) bool { return c.key == key && c.appliesTo(entity) })
	if index < 0 {
		return conditionField{}, false
	}
	return conditionFields[index], true
}

// controlTargets lists the fields of the entity a filter control may target.
func controlTargets(control, entity string) []string {
	fields := []string{}
	for _, condition := range conditionFields {
		if condition.control == control && condition.appliesTo(entity) {
			fields = append(fields, condition.field)
		}
	}
	return fields
}

func controlKind(control string) string {
	return controlCondition(control).kind
}

// controlField is the field a control of names stands for.
func controlField(control string) string {
	return controlCondition(control).field
}

func controlCondition(control string) conditionField {
	return conditionFields[slices.IndexFunc(conditionFields, func(c conditionField) bool { return c.control == control })]
}

func buildCatalog() *model.ReportCatalog {
	catalog := &model.ReportCatalog{
		Version: constants.ReportVersion,
		Blocks:  blockTypes,
		Orders:  groupOrders,
		Widths:  blockWidths,
		Limits: model.ReportCatalogLimits{
			Filters:         constants.ReportMaxFilters,
			Blocks:          constants.ReportMaxBlocks,
			Groups:          constants.ReportMaxGroups,
			DefaultGroups:   constants.ReportDefaultGroups,
			Series:          constants.ReportMaxSeries,
			Buckets:         constants.ReportMaxBuckets,
			Values:          constants.ReportMaxValues,
			TextLength:      constants.ReportMaxTextLength,
			DefinitionBytes: constants.ReportMaxDefinitionBytes,
		},
	}
	for _, name := range entityNames {
		entity := model.ReportCatalogEntity{Name: name, Measures: entityMeasures[name]}
		for _, field := range groupFields[name] {
			catalogField := model.ReportCatalogField{Name: field}
			if isTimeField(field) {
				catalogField.Buckets = timeBuckets
			}
			entity.Fields = append(entity.Fields, catalogField)
		}
		for _, condition := range conditionFields {
			if condition.appliesTo(name) {
				entity.Where = append(entity.Where, model.ReportCatalogWhere{
					Key: condition.key, Kind: condition.kind, IsNullable: condition.isNullable,
				})
			}
		}
		catalog.Entities = append(catalog.Entities, entity)
	}
	for _, name := range filterControls {
		control := model.ReportCatalogControl{Name: name, Kind: controlKind(name), Targets: map[string][]string{}}
		for _, entity := range entityNames {
			control.Targets[entity] = controlTargets(name, entity)
		}
		catalog.Controls = append(catalog.Controls, control)
	}
	return catalog
}
