package report

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/urlutil"
)

const (
	maxDetails        = 100
	maxMessageDetails = 10
)

// definitionValidator walks the decoded JSON and collects every mistake with its path.
type definitionValidator struct {
	details []errs.Detail
}

func (v *definitionValidator) fail(path, format string, args ...any) {
	if len(v.details) < maxDetails {
		v.details = append(v.details, errs.Detail{Path: path, Message: fmt.Sprintf(format, args...)})
	}
}

func (v *definitionValidator) err() error {
	return v.errShowing(maxMessageDetails)
}

// errShowing names up to maxShown mistakes in the error text; the details hold them all.
func (v *definitionValidator) errShowing(maxShown int) error {
	if len(v.details) == 0 {
		return nil
	}
	shown := make([]string, 0, min(len(v.details), maxShown))
	for _, detail := range v.details[:min(len(v.details), maxShown)] {
		shown = append(shown, detail.Path+": "+detail.Message)
	}
	message := errs.ErrReportDefinitionInvalid.Message + ": " + strings.Join(shown, "; ")
	if rest := len(v.details) - len(shown); rest > 0 {
		message += fmt.Sprintf("; and %d more", rest)
	}
	return errs.ErrReportDefinitionInvalid.WithMessage(message).WithDetails(v.details)
}

// decodeTree keeps numbers as written, so ids survive.
func decodeTree(raw []byte) (any, error) {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	var tree any
	if err := decoder.Decode(&tree); err != nil {
		return nil, errs.ErrBadRequest
	}
	if _, err := decoder.Token(); err != io.EOF {
		return nil, errs.ErrBadRequest
	}
	return tree, nil
}

func decodeBody(raw []byte) (map[string]any, error) {
	tree, err := decodeTree(raw)
	if err != nil {
		return nil, err
	}
	body, isObject := tree.(map[string]any)
	if !isObject {
		v := &definitionValidator{}
		v.fail("body", "must be an object")
		return nil, v.err()
	}
	return body, nil
}

func checkVersion(body map[string]any) error {
	definition, _ := body["definition"].(map[string]any)
	if version, isNumber := definition["v"].(json.Number); isNumber && version.String() != strconv.Itoa(constants.ReportVersion) {
		return errs.ErrReportVersionUnsupported
	}
	return nil
}

// parseQuery turns a request body into a query that uses only what the catalog offers.
// A body with idReport takes the project, and a missing definition, from the loaded report.
func parseQuery(raw []byte, loadReport func(idReport int64) (*model.Report, error)) (*model.ReportQueryReq, error) {
	body, err := decodeBody(raw)
	if err != nil {
		return nil, err
	}
	v := &definitionValidator{}
	req := &model.ReportQueryReq{}
	v.keys("", body, "idProject", "scope", "idReport", "tz", "definition", "filterValues", "blockIds")
	req.Tz, _ = body["tz"].(string)
	v.target(body, &req.ReportTarget)
	if req.IdReport != nil {
		report, err := loadReport(*req.IdReport)
		if err != nil {
			return nil, err
		}
		req.IdProject = &report.IdProject
		if body["definition"] == nil {
			if body["definition"], err = decodeTree(report.Definition); err != nil {
				return nil, fmt.Errorf("decoding stored report: %w", err)
			}
		}
	}
	if err := checkVersion(body); err != nil {
		return nil, err
	}
	drafts := v.definition(body["definition"], &req.Definition)
	if drafts != nil {
		v.filterValues(body, drafts, req)
	}
	v.blockIds(body, req)
	return req, v.err()
}

func parseFilterOptions(raw []byte) (*model.ReportFilterOptionsReq, error) {
	body, err := decodeBody(raw)
	if err != nil {
		return nil, err
	}
	v := &definitionValidator{}
	req := &model.ReportFilterOptionsReq{}
	v.keys("", body, "idProject", "scope", "idReport", "controls")
	v.target(body, &req.ReportTarget)
	controls, _ := body["controls"].([]any)
	if len(controls) == 0 || len(controls) > len(optionControls) {
		v.fail("controls", "must be a list of 1 to %d controls", len(optionControls))
		return nil, v.err()
	}
	for i, control := range controls {
		req.Controls = append(req.Controls, v.oneOf(fmt.Sprintf("controls[%d]", i), control, optionControls))
	}
	return req, v.err()
}

func parseValidation(raw []byte) error {
	body, err := decodeBody(raw)
	if err != nil {
		return err
	}
	if err := checkVersion(body); err != nil {
		return err
	}
	v := &definitionValidator{}
	v.keys("", body, "definition")
	v.definition(body["definition"], &model.ReportDefinition{})
	return v.err()
}

func parseNewReport(raw []byte) (*model.Report, error) {
	body, err := decodeBody(raw)
	if err != nil {
		return nil, err
	}
	v := &definitionValidator{}
	idProject, isId := jsonId(body["idProject"])
	if !isId {
		v.fail("idProject", "must be a project id")
	}
	delete(body, "idProject")
	for _, key := range []string{"name", "definition"} {
		if body[key] == nil {
			v.fail(key, "is required")
		}
	}
	req, err := v.editReport(body)
	if err != nil {
		return nil, err
	}
	report := &model.Report{IdProject: idProject, Name: *req.Name, Definition: req.Definition}
	if req.Description != nil {
		report.Description = *req.Description
	}
	report.IsShared = req.IsShared != nil && *req.IsShared
	return report, nil
}

func parseEditReport(raw []byte) (*model.EditReportReq, error) {
	body, err := decodeBody(raw)
	if err != nil {
		return nil, err
	}
	return (&definitionValidator{}).editReport(body)
}

// editReport reads the editable fields. The definition is encoded again from the checked tree.
func (v *definitionValidator) editReport(body map[string]any) (*model.EditReportReq, error) {
	if err := checkVersion(body); err != nil {
		return nil, err
	}
	v.keys("", body, "name", "description", "isShared", "definition", "updateAt")
	req := &model.EditReportReq{}
	if raw, isPresent := present(body, "updateAt"); isPresent {
		text, _ := raw.(string)
		updateAt, err := time.Parse(time.RFC3339, text)
		if err != nil {
			v.fail("updateAt", "must be a time in RFC 3339")
		}
		updateAt = updateAt.UTC()
		req.UpdateAt = &updateAt
	}
	if raw, isPresent := present(body, "name"); isPresent {
		req.Name = v.text("name", raw, 1, constants.ReportMaxNameLength)
	}
	if raw, isPresent := present(body, "description"); isPresent {
		req.Description = v.text("description", raw, 0, constants.ReportMaxDescription)
	}
	if raw, isPresent := present(body, "isShared"); isPresent {
		isShared, isBool := raw.(bool)
		if !isBool {
			v.fail("isShared", "must be true or false")
		}
		req.IsShared = &isShared
	}
	if raw, isPresent := present(body, "definition"); isPresent {
		v.definition(raw, &model.ReportDefinition{})
		encoded, err := json.Marshal(raw)
		if err != nil {
			return nil, fmt.Errorf("encoding report definition: %w", err)
		}
		req.Definition = encoded
	}
	return req, v.err()
}

// text trims the value and checks its length in characters.
func (v *definitionValidator) text(path string, raw any, minimum, maximum int) *string {
	text, isString := raw.(string)
	text = strings.TrimSpace(text)
	length := utf8.RuneCountInString(text)
	if !isString || length < minimum || length > maximum || hasNul(text) {
		v.fail(path, "must be a string of %d to %d characters", minimum, maximum)
	}
	return &text
}

// hasNul finds the one character the database cannot store.
func hasNul(text string) bool {
	return strings.ContainsRune(text, 0)
}

func (v *definitionValidator) target(body map[string]any, req *model.ReportTarget) {
	rawProject, hasProject := present(body, "idProject")
	rawScope, hasScope := present(body, "scope")
	rawReport, hasReport := present(body, "idReport")
	switch {
	case hasReport && (hasProject || hasScope):
		v.fail("idReport", "cannot be combined with idProject or scope")
	case hasReport:
		id, isId := jsonId(rawReport)
		if !isId {
			v.fail("idReport", "must be a report id")
			return
		}
		req.IdReport = &id
	case hasProject && hasScope:
		v.fail("scope", "cannot be combined with idProject")
	case hasProject:
		id, isId := jsonId(rawProject)
		if !isId {
			v.fail("idProject", "must be a project id")
			return
		}
		req.IdProject = &id
	case hasScope:
		scope, isObject := v.object("scope", rawScope)
		if !isObject {
			return
		}
		v.keys("scope", scope, "projects")
		req.Scope = v.scope(scope["projects"])
	default:
		v.fail("idProject", "idProject, scope or idReport is required")
	}
}

func (v *definitionValidator) scope(raw any) *model.ReportScope {
	const path = "scope.projects"
	if raw == "all" {
		return &model.ReportScope{IsAll: true}
	}
	items, isList := raw.([]any)
	if !isList || len(items) == 0 {
		v.fail(path, `must be "all" or a non-empty list of project ids`)
		return nil
	}
	scope := &model.ReportScope{}
	for i, item := range items {
		id, isId := jsonId(item)
		if !isId {
			v.fail(fmt.Sprintf("%s[%d]", path, i), "must be a project id")
			continue
		}
		scope.IdsProject = append(scope.IdsProject, id)
	}
	return scope
}

func (v *definitionValidator) blockIds(body map[string]any, req *model.ReportQueryReq) {
	raw, isPresent := present(body, "blockIds")
	if !isPresent {
		return
	}
	items, isList := raw.([]any)
	if !isList || len(items) == 0 {
		v.fail("blockIds", "must be a non-empty list of block ids")
		return
	}
	for i, item := range items {
		id, _ := item.(string)
		if !slices.ContainsFunc(req.Definition.Blocks, func(b model.ReportBlock) bool { return b.Id == id }) {
			v.fail(fmt.Sprintf("blockIds[%d]", i), "no block has this id")
			continue
		}
		req.IdsBlock = append(req.IdsBlock, id)
	}
}

// filterDraft keeps what the values of a filter are checked against.
type filterDraft struct {
	control  string
	fallback any
	// isNullable is set when null can mean "no assignee" for at least one block.
	isNullable bool
}

// definition fills out and returns the filters by id, or nil when it cannot be read at all.
func (v *definitionValidator) definition(raw any, out *model.ReportDefinition) map[string]*filterDraft {
	const path = "definition"
	definition, isObject := v.object(path, raw)
	if !isObject {
		return nil
	}
	if encoded, err := json.Marshal(definition); err != nil || len(encoded) > constants.ReportMaxDefinitionBytes {
		v.fail(path, "must not exceed %d bytes", constants.ReportMaxDefinitionBytes)
		return nil
	}
	v.keys(path, definition, "v", "filters", "blocks")
	if _, isNumber := definition["v"].(json.Number); !isNumber {
		v.fail(path+".v", "must be %d", constants.ReportVersion)
	}

	drafts := v.filters(definition, out)
	v.blocks(definition, drafts, out)

	for i := range out.Filters {
		filter := &out.Filters[i]
		draft := drafts[filter.Id]
		if draft != nil && draft.fallback != nil {
			filter.Default = v.filterValue(fmt.Sprintf("%s.filters[%d].default", path, i), draft, draft.fallback)
		}
	}
	return drafts
}

func (v *definitionValidator) filterValues(body map[string]any, drafts map[string]*filterDraft, req *model.ReportQueryReq) {
	raw, isPresent := present(body, "filterValues")
	if !isPresent {
		return
	}
	values, isObject := v.object("filterValues", raw)
	if !isObject {
		return
	}
	req.FilterValues = map[string]*model.ReportValue{}
	for _, id := range sortedKeys(values) {
		path := "filterValues." + id
		draft := drafts[id]
		switch {
		case draft == nil:
			v.fail(path, "no filter has this id")
		case values[id] == nil:
			req.FilterValues[id] = nil
		default:
			req.FilterValues[id] = v.filterValue(path, draft, values[id])
		}
	}
}

func (v *definitionValidator) filterValue(path string, draft *filterDraft, raw any) *model.ReportValue {
	if !slices.Contains(filterControls, draft.control) {
		return nil
	}
	kind := controlKind(draft.control)
	isNullable := kind == kindNames || draft.isNullable
	return v.value(path, kind, isNullable, raw)
}

// filters fills every list item, invalid ones too, so indexes match the paths.
func (v *definitionValidator) filters(definition map[string]any, out *model.ReportDefinition) map[string]*filterDraft {
	const path = "definition.filters"
	drafts := map[string]*filterDraft{}
	items := v.list(path, definition["filters"], constants.ReportMaxFilters)
	for i, item := range items {
		itemPath := fmt.Sprintf("%s[%d]", path, i)
		out.Filters = append(out.Filters, model.ReportFilter{Targets: map[string]string{}})
		raw, isObject := v.object(itemPath, item)
		if !isObject {
			continue
		}
		v.keys(itemPath, raw, "id", "control", "targets", "default")
		filter := &out.Filters[i]
		draft := &filterDraft{fallback: raw["default"]}
		draft.control = v.oneOf(itemPath+".control", raw["control"], filterControls)

		targets, isTargets := raw["targets"].(map[string]any)
		if !isTargets || len(targets) == 0 {
			v.fail(itemPath+".targets", "must name a field for at least one entity")
		}
		for _, entity := range sortedKeys(targets) {
			targetPath := itemPath + ".targets." + entity
			if !slices.Contains(entityNames, entity) {
				v.fail(targetPath, "must be one of %s", strings.Join(entityNames, ", "))
				continue
			}
			if draft.control == "" {
				continue
			}
			field := v.oneOf(targetPath, targets[entity], controlTargets(draft.control, entity))
			if field == "" {
				continue
			}
			filter.Targets[entity] = field
			draft.isNullable = draft.isNullable || field == constants.ReportFieldAssignee
		}

		id, _ := raw["id"].(string)
		if id == "" || hasNul(id) || drafts[id] != nil {
			v.fail(itemPath+".id", "must be a non-empty string unique among filters")
			continue
		}
		filter.Id = id
		drafts[id] = draft
	}
	return drafts
}

func (v *definitionValidator) blocks(definition map[string]any, drafts map[string]*filterDraft, out *model.ReportDefinition) {
	const path = "definition.blocks"
	seen := map[string]bool{}
	for i, item := range v.list(path, definition["blocks"], constants.ReportMaxBlocks) {
		itemPath := fmt.Sprintf("%s[%d]", path, i)
		raw, isObject := v.object(itemPath, item)
		if !isObject {
			continue
		}
		block := v.block(itemPath, raw, drafts)
		if block.Id == "" || hasNul(block.Id) || seen[block.Id] {
			v.fail(itemPath+".id", "must be a non-empty string unique among blocks")
		}
		seen[block.Id] = true
		out.Blocks = append(out.Blocks, block)
	}
}

func (v *definitionValidator) block(path string, raw map[string]any, drafts map[string]*filterDraft) model.ReportBlock {
	block := model.ReportBlock{Filters: map[string]*string{}}
	block.Id, _ = raw["id"].(string)
	if title, hasTitle := raw["title"]; hasTitle {
		if text, isString := title.(string); !isString || hasNul(text) {
			v.fail(path+".title", "must be a string without the NUL character")
		}
	}
	width, isNumber := jsonInt(raw["w"])
	if !isNumber || !slices.Contains(blockWidths, int(width)) {
		v.fail(path+".w", "must be one of 3, 4, 6, 8, 12")
	}

	types := make([]string, len(blockTypes))
	for i, known := range blockTypes {
		types[i] = known.Type
	}
	block.Type = v.oneOf(path+".type", raw["type"], types)
	if block.Type == "" {
		return block
	}
	kind := blockTypes[slices.Index(types, block.Type)]
	if !kind.HasQuery {
		v.keys(path, raw, "id", "type", "title", "w", "text")
		text, isString := raw["text"].(string)
		if !isString || hasNul(text) || utf8.RuneCountInString(text) > constants.ReportMaxTextLength {
			v.fail(path+".text", "must be a string of at most %d characters", constants.ReportMaxTextLength)
		}
		return block
	}

	v.keys(path, raw, "id", "type", "title", "w", "filters", "query")
	if query, isObject := v.object(path+".query", raw["query"]); isObject {
		block.Query = v.query(path+".query", query, kind)
	}
	if rawFilters, isPresent := present(raw, "filters"); isPresent && block.Query != nil {
		v.blockFilters(path+".filters", rawFilters, drafts, &block)
	}
	return block
}

func (v *definitionValidator) blockFilters(path string, raw any, drafts map[string]*filterDraft, block *model.ReportBlock) {
	exceptions, isObject := v.object(path, raw)
	if !isObject {
		return
	}
	for _, id := range sortedKeys(exceptions) {
		itemPath := path + "." + id
		draft := drafts[id]
		if draft == nil {
			v.fail(itemPath, "no filter has this id")
			continue
		}
		if exceptions[id] == nil {
			block.Filters[id] = nil
			continue
		}
		if draft.control == "" || block.Query.Entity == "" {
			continue
		}
		field := v.oneOf(itemPath, exceptions[id], controlTargets(draft.control, block.Query.Entity))
		if field == "" {
			continue
		}
		block.Filters[id] = &field
		draft.isNullable = draft.isNullable || field == constants.ReportFieldAssignee
	}
}

func (v *definitionValidator) query(path string, raw map[string]any, kind model.ReportCatalogBlock) *model.ReportQuery {
	v.keys(path, raw, "entity", "measure", "groupBy", "where", "limit", "order")
	query := &model.ReportQuery{
		Limit: constants.ReportDefaultGroups,
		Order: constants.ReportOrderValue,
		Where: map[string]*model.ReportValue{},
	}
	if rawLimit, isPresent := present(raw, "limit"); isPresent {
		limit, isNumber := jsonInt(rawLimit)
		if !isNumber || limit < 1 || limit > constants.ReportMaxGroups {
			v.fail(path+".limit", "must be a whole number from 1 to %d", constants.ReportMaxGroups)
		}
		query.Limit = int(limit)
	}
	if rawOrder, isPresent := present(raw, "order"); isPresent {
		query.Order = v.oneOf(path+".order", rawOrder, groupOrders)
	}
	query.Entity = v.oneOf(path+".entity", raw["entity"], entityNames)
	if query.Entity == "" {
		return query
	}
	query.Measure = v.measure(path+".measure", raw["measure"], query.Entity)
	query.GroupBy = v.groupBy(path+".groupBy", raw, query.Entity, kind)

	rawWhere, isPresent := present(raw, "where")
	if !isPresent {
		return query
	}
	where, isObject := v.object(path+".where", rawWhere)
	if !isObject {
		return query
	}
	for _, key := range sortedKeys(where) {
		keyPath := path + ".where." + key
		condition, isKnown := conditionByKey(query.Entity, key)
		if !isKnown {
			v.fail(keyPath, "is not a condition of %s", query.Entity)
			continue
		}
		query.Where[condition.field] = v.value(keyPath, condition.kind, condition.isNullable, where[key])
	}
	return query
}

func (v *definitionValidator) measure(path string, raw any, entity string) model.ReportMeasure {
	object, isObject := v.object(path, raw)
	if !isObject {
		return model.ReportMeasure{}
	}
	v.keys(path, object, "op", "field")
	op, _ := object["op"].(string)
	field, _ := object["field"].(string)
	rawField, hasField := present(object, "field")
	_, isString := rawField.(string)
	isKnown := slices.ContainsFunc(entityMeasures[entity], func(m model.ReportCatalogMeasure) bool {
		return m.Op == op && m.Field == field
	})
	if !isKnown || (hasField && (!isString || field == "")) {
		v.fail(path, "is not a measure of %s; see the catalog", entity)
	}
	return model.ReportMeasure{Op: op, Field: field}
}

func (v *definitionValidator) groupBy(path string, raw map[string]any, entity string, kind model.ReportCatalogBlock) []model.ReportGroup {
	items := []any{}
	if rawGroups, isPresent := present(raw, "groupBy"); isPresent {
		list, isList := rawGroups.([]any)
		if !isList {
			v.fail(path, "must be a list")
			return nil
		}
		items = list
	}
	if len(items) < kind.MinGroups || len(items) > kind.MaxGroups {
		v.fail(path, "must have %d to %d fields in a %s block", kind.MinGroups, kind.MaxGroups, kind.Type)
		return nil
	}
	groups := []model.ReportGroup{}
	for i, item := range items {
		itemPath := fmt.Sprintf("%s[%d]", path, i)
		object, isObject := v.object(itemPath, item)
		if !isObject {
			continue
		}
		v.keys(itemPath, object, "field", "bucket")
		group := model.ReportGroup{Field: v.oneOf(itemPath+".field", object["field"], groupFields[entity])}
		if group.Field == "" {
			continue
		}
		isRepeated := slices.ContainsFunc(groups, func(g model.ReportGroup) bool { return g.Field == group.Field })
		isTime := isTimeField(group.Field)
		switch {
		case isRepeated:
			v.fail(itemPath+".field", "is already used")
		case isTime && i > 0:
			v.fail(itemPath+".field", "a time field can only be the first")
		case isTime:
			group.Bucket = v.oneOf(itemPath+".bucket", object["bucket"], timeBuckets)
		case object["bucket"] != nil:
			v.fail(itemPath+".bucket", "belongs only to a time field")
		}
		groups = append(groups, group)
	}
	return groups
}

func (v *definitionValidator) value(path, kind string, isNullable bool, raw any) *model.ReportValue {
	switch kind {
	case kindPeriod:
		return v.period(path, raw)
	case kindFlag:
		flag, isBool := raw.(bool)
		if !isBool {
			v.fail(path, "must be true or false")
		}
		return &model.ReportValue{IsTrue: flag}
	}

	items, isList := raw.([]any)
	if !isList || len(items) == 0 || len(items) > constants.ReportMaxValues {
		v.fail(path, "must be a list of 1 to %d values", constants.ReportMaxValues)
		return nil
	}
	value := &model.ReportValue{}
	for i, item := range items {
		itemPath := fmt.Sprintf("%s[%d]", path, i)
		if item == nil {
			if !isNullable {
				v.fail(itemPath, "null has no meaning here")
			}
			value.HasNull = true
			continue
		}
		if kind == kindNames {
			name, isString := item.(string)
			if !isString || name == "" || hasNul(name) {
				v.fail(itemPath, "must be a name")
				continue
			}
			value.Names = append(value.Names, name)
			continue
		}
		id, isId := jsonId(item)
		if !isId {
			v.fail(itemPath, "must be an id")
			continue
		}
		value.Ids = append(value.Ids, id)
	}
	return value
}

func (v *definitionValidator) period(path string, raw any) *model.ReportValue {
	object, isObject := v.object(path, raw)
	if !isObject {
		return nil
	}
	v.keys(path, object, "from", "to", "within")
	period := &model.ReportPeriod{From: v.day(path+".from", object["from"]), To: v.day(path+".to", object["to"])}
	hasDays := object["from"] != nil || object["to"] != nil
	hasWithin := object["within"] != nil
	switch {
	case hasDays == hasWithin:
		v.fail(path, `must have either "from" and/or "to", or "within"`)
	case hasWithin:
		text, _ := object["within"].(string)
		within, err := urlutil.ParsePositiveDuration(text)
		if err != nil {
			v.fail(path+".within", `must be a duration such as "30d" or "12h"`)
		}
		period.Within = within
	case period.From != nil && period.To != nil && period.To.Before(*period.From):
		v.fail(path, `"from" must not be after "to"`)
	}
	return &model.ReportValue{Period: period}
}

func (v *definitionValidator) day(path string, raw any) *time.Time {
	if raw == nil {
		return nil
	}
	text, _ := raw.(string)
	day, err := time.Parse(time.DateOnly, text)
	if err != nil {
		v.fail(path, "must be a day written as YYYY-MM-DD")
		return nil
	}
	return &day
}

func (v *definitionValidator) object(path string, raw any) (map[string]any, bool) {
	object, isObject := raw.(map[string]any)
	if !isObject {
		v.fail(path, "must be an object")
	}
	return object, isObject
}

func (v *definitionValidator) list(path string, raw any, limit int) []any {
	items, isList := raw.([]any)
	if !isList || len(items) > limit {
		v.fail(path, "must be a list of at most %d items", limit)
		return nil
	}
	return items
}

func (v *definitionValidator) oneOf(path string, raw any, allowed []string) string {
	text, _ := raw.(string)
	if !slices.Contains(allowed, text) {
		v.fail(path, "must be one of %s", strings.Join(allowed, ", "))
		return ""
	}
	return text
}

func (v *definitionValidator) keys(path string, object map[string]any, allowed ...string) {
	for _, key := range sortedKeys(object) {
		if slices.Contains(allowed, key) {
			continue
		}
		keyPath := key
		if path != "" {
			keyPath = path + "." + key
		}
		v.fail(keyPath, "is not a known key")
	}
}

func sortedKeys(object map[string]any) []string {
	return slices.Sorted(maps.Keys(object))
}

// present treats null in an optional key as a missing key.
func present(object map[string]any, key string) (any, bool) {
	raw := object[key]
	return raw, raw != nil
}

func jsonInt(raw any) (int64, bool) {
	number, isNumber := raw.(json.Number)
	if !isNumber {
		return 0, false
	}
	parsed, err := number.Int64()
	return parsed, err == nil
}

func jsonId(raw any) (int64, bool) {
	id, isNumber := jsonInt(raw)
	return id, isNumber && id > 0
}
