package report

import (
	"slices"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

// fieldValue is one condition of a block, from its where or from a report filter.
type fieldValue struct {
	field string
	value *model.ReportValue
}

// blockValues lists the conditions of the block; a filter lifted by null or by the block adds none.
func blockValues(req *model.ReportQueryReq, block model.ReportBlock) []fieldValue {
	values := []fieldValue{}
	for _, condition := range conditionFields {
		if value := block.Query.Where[condition.field]; value != nil {
			values = append(values, fieldValue{field: condition.field, value: value})
		}
	}
	for _, filter := range req.Definition.Filters {
		value := filter.Default
		if override, isSet := req.FilterValues[filter.Id]; isSet {
			value = override
		}
		field := filter.Targets[block.Query.Entity]
		if exception, isSet := block.Filters[filter.Id]; isSet {
			if exception == nil {
				continue
			}
			field = *exception
		}
		if value != nil && field != "" {
			values = append(values, fieldValue{field: field, value: value})
		}
	}
	return values
}

// nameIds maps a field and a name as written in the report to ids; an unknown name has none.
type nameIds map[string]map[string][]int64

// blockConditions is everything a block is limited by.
type blockConditions struct {
	sets    []model.FilterSet
	periods map[string]model.FilterPeriod
	isOpen  *bool
	unknown []string
}

func resolveConditions(values []fieldValue, names nameIds, now time.Time, zone *time.Location) *blockConditions {
	resolved := &blockConditions{periods: map[string]model.FilterPeriod{}}
	for _, item := range values {
		index := slices.IndexFunc(conditionFields, func(c conditionField) bool { return c.field == item.field })
		condition := conditionFields[index]
		switch condition.kind {
		case kindPeriod:
			resolved.addPeriod(item, now, zone)
		case kindFlag:
			resolved.isOpen = &item.value.IsTrue
		case kindNames:
			ids := []int64{}
			for _, name := range item.value.Names {
				known := names[item.field][name]
				if len(known) == 0 && !slices.Contains(resolved.unknown, name) {
					resolved.unknown = append(resolved.unknown, name)
				}
				ids = append(ids, known...)
			}
			resolved.sets = append(resolved.sets, model.FilterSet{Field: item.field, Ids: ids, HasNull: item.value.HasNull})
		default:
			// A shared user filter may hold null, which only a field without a value can match.
			hasNull := item.value.HasNull && condition.isNullable
			resolved.sets = append(resolved.sets, model.FilterSet{Field: item.field, Ids: item.value.Ids, HasNull: hasNull})
		}
	}
	return resolved
}

// addPeriod narrows the period of the field to the part both have in common.
func (c *blockConditions) addPeriod(item fieldValue, now time.Time, zone *time.Location) {
	period := item.value.Period
	var from, to time.Time
	if period.Within > 0 {
		from = now.Add(-period.Within)
	}
	if period.From != nil {
		from = startOfDay(*period.From, zone)
	}
	if period.To != nil {
		// The end of a period is included, and the database keeps microseconds.
		to = startOfDay(period.To.AddDate(0, 0, 1), zone).Add(-time.Microsecond)
	}
	common := c.periods[item.field]
	common.Field = item.field
	if from.After(common.From) {
		common.From = from
	}
	if !to.IsZero() && (common.To.IsZero() || to.Before(common.To)) {
		common.To = to
	}
	c.periods[item.field] = common
}

// apply writes the conditions into the aggregation.
func (c *blockConditions) apply(aggregate *model.ReportAggregate) {
	for _, set := range c.sets {
		switch set.Field {
		case constants.ReportFieldProject:
			narrowed := []int64{}
			for _, id := range aggregate.IdsProject {
				if slices.Contains(set.Ids, id) {
					narrowed = append(narrowed, id)
				}
			}
			aggregate.IdsProject = narrowed
			continue
		case constants.ReportFieldUser:
			aggregate.Users = append(aggregate.Users, set)
			continue
		case constants.ReportFieldTag:
			if aggregate.ShownTags == nil {
				aggregate.ShownTags = &model.FilterSet{Field: set.Field}
			}
			aggregate.ShownTags.Ids = append(aggregate.ShownTags.Ids, set.Ids...)
			aggregate.ShownTags.HasNull = aggregate.ShownTags.HasNull || set.HasNull
		}
		aggregate.Issue.Sets = append(aggregate.Issue.Sets, set)
	}
	if c.isOpen != nil {
		isFinal := !*c.isOpen
		aggregate.Issue.IsFinal = &isFinal
	}
	for field, period := range c.periods {
		if field == constants.ReportFieldStartAt {
			aggregate.StartAt = period
			continue
		}
		aggregate.Issue.Periods = append(aggregate.Issue.Periods, period)
	}
}
