package repository

import (
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ReportQueryRepository struct {
	pool *pgxpool.Pool
}

func NewReportQueryRepository(pool *pgxpool.Pool) *ReportQueryRepository {
	return &ReportQueryRepository{pool: pool}
}

// reportMeasureColumn is the value of a source row; condition drops rows the measure does not count.
type reportMeasureColumn struct {
	expr      string
	condition string
}

var (
	leadTimeColumn  = reportMeasureColumn{expr: "extract(epoch FROM iss.closed_at - iss.create_at)::float8"}
	cycleTimeColumn = reportMeasureColumn{expr: "extract(epoch FROM iss.closed_at - iss.started_at)::float8", condition: "iss.started_at IS NOT NULL"}
)

var reportMeasureColumns = map[string]map[model.ReportMeasure]reportMeasureColumn{
	constants.ReportEntityIssue: {
		{Op: constants.ReportOpCount}:                                           {expr: "1"},
		{Op: constants.ReportOpSum, Field: constants.ReportMeasureEstimated}:    {expr: "iss.estimated", condition: "NOT iss.is_summary"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasureEstimated}:    {expr: "iss.estimated", condition: "NOT iss.is_summary AND iss.estimated > 0"},
		{Op: constants.ReportOpSum, Field: constants.ReportMeasureTracked}:      {expr: "iss.tracked"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasureTracked}:      {expr: "iss.tracked"},
		{Op: constants.ReportOpSum, Field: constants.ReportMeasurePoints}:       {expr: "iss.points"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasurePoints}:       {expr: "iss.points", condition: "iss.points IS NOT NULL"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasureLeadTime}:     leadTimeColumn,
		{Op: constants.ReportOpMedian, Field: constants.ReportMeasureLeadTime}:  leadTimeColumn,
		{Op: constants.ReportOpP85, Field: constants.ReportMeasureLeadTime}:     leadTimeColumn,
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasureCycleTime}:    cycleTimeColumn,
		{Op: constants.ReportOpMedian, Field: constants.ReportMeasureCycleTime}: cycleTimeColumn,
		{Op: constants.ReportOpP85, Field: constants.ReportMeasureCycleTime}:    cycleTimeColumn,
	},
	constants.ReportEntityTrack: {
		{Op: constants.ReportOpCount}:                                      {expr: "1"},
		{Op: constants.ReportOpSum, Field: constants.ReportMeasureTracked}: {expr: "trk.tracked"},
		{Op: constants.ReportOpAvg, Field: constants.ReportMeasureTracked}: {expr: "trk.tracked"},
	},
}

var reportAggregates = map[string]string{
	constants.ReportOpCount:  "count(*)::float8",
	constants.ReportOpSum:    "COALESCE(sum(v), 0)::float8",
	constants.ReportOpAvg:    "avg(v)::float8",
	constants.ReportOpMedian: "percentile_cont(0.5) WITHIN GROUP (ORDER BY v)",
	constants.ReportOpP85:    "percentile_cont(0.85) WITHIN GROUP (ORDER BY v)",
}

var reportSources = map[string]string{
	constants.ReportEntityIssue: "issues.issue iss",
	constants.ReportEntityTrack: "issues.track trk JOIN issues.issue iss ON iss.id_issue = trk.id_issue",
}

// reportDimension is the SQL of a group field; %[1]s stands for the alias of the group.
type reportDimension struct {
	join  string
	key   string // text, NULL when the task has no value
	label string
	id    string
	// isNamed groups by the name, so several ids share one group.
	isNamed bool
}

var reportDimensions = map[string]reportDimension{
	constants.ReportFieldProject: {
		join: "JOIN projects.project %[1]s_t ON %[1]s_t.id_project = iss.id_project",
		key:  "%[1]s_t.id_project::text", label: "%[1]s_t.name::text", id: "%[1]s_t.id_project",
	},
	constants.ReportFieldState: {
		join: "LEFT JOIN issues.state %[1]s_t ON %[1]s_t.id_state = iss.id_state",
		key:  "lower(%[1]s_t.name)", label: "%[1]s_t.name::text", id: "%[1]s_t.id_state", isNamed: true,
	},
	constants.ReportFieldSeverity: {
		join: "LEFT JOIN issues.severity %[1]s_t ON %[1]s_t.id_severity = iss.id_severity",
		key:  "lower(%[1]s_t.title)", label: "%[1]s_t.title::text", id: "%[1]s_t.id_severity", isNamed: true,
	},
	constants.ReportFieldIssueType: {
		join: "LEFT JOIN issues.issue_type %[1]s_t ON %[1]s_t.id_issue_type = iss.id_issue_type",
		key:  "lower(%[1]s_t.name)", label: "%[1]s_t.name::text", id: "%[1]s_t.id_issue_type", isNamed: true,
	},
	constants.ReportFieldTag: {
		join: "LEFT JOIN issues.issue_tag %[1]s_l ON %[1]s_l.id_issue = iss.id_issue LEFT JOIN issues.tag %[1]s_t ON %[1]s_t.id_tag = %[1]s_l.id_tag",
		key:  "lower(%[1]s_t.name)", label: "%[1]s_t.name::text", id: "%[1]s_t.id_tag", isNamed: true,
	},
	constants.ReportFieldSprint: {
		join: "LEFT JOIN issues.sprint %[1]s_t ON %[1]s_t.id_sprint = iss.id_sprint",
		key:  "lower(%[1]s_t.name)", label: "%[1]s_t.name", id: "%[1]s_t.id_sprint", isNamed: true,
	},
	constants.ReportFieldAssignee: {
		join: "LEFT JOIN users.user %[1]s_t ON %[1]s_t.id_user = iss.assigned_to",
		key:  "%[1]s_t.id_user::text", label: "%[1]s_t.name::text", id: "%[1]s_t.id_user",
	},
	constants.ReportFieldAuthor: {
		join: "LEFT JOIN users.user %[1]s_t ON %[1]s_t.id_user = iss.create_by",
		key:  "%[1]s_t.id_user::text", label: "%[1]s_t.name::text", id: "%[1]s_t.id_user",
	},
	constants.ReportFieldUser: {
		join: "LEFT JOIN users.user %[1]s_t ON %[1]s_t.id_user = trk.id_user",
		key:  "%[1]s_t.id_user::text", label: "%[1]s_t.name::text", id: "%[1]s_t.id_user",
	},
	constants.ReportFieldIssue: {
		key: "iss.id_issue::text", label: "iss.title::text", id: "iss.id_issue",
	},
	constants.ReportFieldIsOpen: {
		join: "LEFT JOIN issues.state %[1]s_t ON %[1]s_t.id_state = iss.id_state",
		key:  "(%[1]s_t.final IS NOT TRUE)::text", label: "(%[1]s_t.final IS NOT TRUE)::text", id: "NULL::bigint",
	},
}

var reportTimeColumns = map[string]string{
	constants.ReportFieldCreatedAt: "iss.create_at",
	constants.ReportFieldUpdatedAt: "iss.update_at",
	constants.ReportFieldClosedAt:  "iss.closed_at",
	constants.ReportFieldStartAt:   "trk.start_at",
}

// reportClosedCondition keeps the tasks whose time of closing is known and valid.
const reportClosedCondition = "iss.closed_at IS NOT NULL AND " + issueFinalCondition

type reportStatement struct {
	issueFilterBuilder
}

// LimitStatement caps every later statement of the current transaction; the shortest cap is 1 ms.
func (r *ReportQueryRepository) LimitStatement(ctx context.Context, limit time.Duration) error {
	milliseconds := strconv.FormatInt(max(limit.Milliseconds(), 1), 10)
	if _, err := extctx.GetDb(ctx, r.pool).Exec(ctx, "SELECT set_config('statement_timeout', $1, true)", milliseconds); err != nil {
		return fmt.Errorf("setting statement timeout: %w", err)
	}
	return nil
}

// reportNameSources select every value offered in the projects.
var reportNameSources = map[string]string{
	constants.ReportFieldState:     "SELECT t.id_state AS id, t.name, NULL AS color, p.order_rank, p.id_project FROM issues.state t JOIN projects.project_issue_state p ON p.id_state = t.id_state WHERE p.id_project = ANY($1)",
	constants.ReportFieldSeverity:  "SELECT t.id_severity AS id, t.title AS name, t.color, p.order_rank, p.id_project FROM issues.severity t JOIN projects.project_issue_severity p ON p.id_severity = t.id_severity WHERE p.id_project = ANY($1)",
	constants.ReportFieldIssueType: "SELECT id_issue_type AS id, name, NULL AS color, order_rank, id_project FROM issues.issue_type WHERE id_project = ANY($1)",
	constants.ReportFieldTag:       "SELECT id_tag AS id, name, NULL AS color, order_rank, id_project FROM issues.tag WHERE id_project = ANY($1)",
	constants.ReportFieldSprint:    "SELECT id_sprint AS id, name FROM issues.sprint WHERE id_project = ANY($1)",
}

// LoadReportNames finds the ids behind each name regardless of case; an unknown name is missing.
func (r *ReportQueryRepository) LoadReportNames(ctx context.Context, idsProject []int64, field string, names []string) (map[string][]int64, error) {
	source, isKnown := reportNameSources[field]
	if !isKnown {
		return nil, fmt.Errorf("no SQL for the names of field %q", field)
	}
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT wanted.name, array_agg(DISTINCT known.id)
		FROM unnest($2::text[]) wanted(name)
			JOIN (`+source+`) known ON lower(known.name) = lower(wanted.name)
		GROUP BY wanted.name
	`, idsProject, names)
	if err != nil {
		return nil, fmt.Errorf("querying report names: %w", err)
	}
	found := map[string][]int64{}
	var name string
	var ids []int64
	if _, err := pgx.ForEachRow(rows, []any{&name, &ids}, func() error {
		found[name] = slices.Clone(ids)
		return nil
	}); err != nil {
		return nil, fmt.Errorf("collecting report names: %w", err)
	}
	return found, nil
}

// LoadReportFieldFilterOptions lists each name once regardless of case, in the order of the first project that has it.
func (r *ReportQueryRepository) LoadReportFieldFilterOptions(ctx context.Context, idsProject []int64, field string) ([]model.ReportFilterOption, error) {
	source, isKnown := reportNameSources[field]
	if !isKnown {
		return nil, fmt.Errorf("no SQL for the names of field %q", field)
	}
	return r.loadReportFilterOptions(ctx, `
		SELECT 0::bigint, name, COALESCE(color, '') FROM (
			SELECT DISTINCT ON (lower(known.name)) known.*
			FROM (`+source+`) known
			ORDER BY lower(known.name), known.id_project, known.id
		) named
		ORDER BY id_project, order_rank, id
	`, idsProject)
}

// LoadReportUserFilterOptions lists the members and everybody else the data of the projects names.
func (r *ReportQueryRepository) LoadReportUserFilterOptions(ctx context.Context, idsProject []int64) ([]model.ReportFilterOption, error) {
	return r.loadReportFilterOptions(ctx, `
		SELECT usr.id_user, usr.name, ''
		FROM users.user usr
		WHERE usr.id_user IN (
			SELECT id_user FROM projects.project_user WHERE id_project = ANY($1)
			UNION
			SELECT ust.id_user FROM projects.project_team prt JOIN users.user_team ust ON ust.id_team = prt.id_team WHERE prt.id_project = ANY($1)
			UNION
			SELECT create_by FROM issues.issue WHERE id_project = ANY($1)
			UNION
			SELECT assigned_to FROM issues.issue WHERE id_project = ANY($1)
			UNION
			SELECT trk.id_user FROM issues.track trk JOIN issues.issue iss ON iss.id_issue = trk.id_issue WHERE iss.id_project = ANY($1)
		)
		ORDER BY lower(usr.name), usr.id_user
	`, idsProject)
}

func (r *ReportQueryRepository) loadReportFilterOptions(ctx context.Context, sql string, idsProject []int64) ([]model.ReportFilterOption, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, sql, idsProject)
	if err != nil {
		return nil, fmt.Errorf("querying report filter options: %w", err)
	}
	options, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (model.ReportFilterOption, error) {
		var option model.ReportFilterOption
		return option, row.Scan(&option.IdUser, &option.Name, &option.Color)
	})
	if err != nil {
		return nil, fmt.Errorf("collecting report filter options: %w", err)
	}
	return options, nil
}

// LoadReportRange returns the first and the last value of a time field and whether any row matches.
func (r *ReportQueryRepository) LoadReportRange(ctx context.Context, q *model.ReportAggregate, field string) (first, last *time.Time, hasRows bool, err error) {
	column, err := reportMeasureOf(q)
	if err != nil {
		return nil, nil, false, err
	}
	timeColumn, isKnown := reportTimeColumns[field]
	if !isKnown {
		return nil, nil, false, fmt.Errorf("no SQL for time field %q", field)
	}
	var stmt reportStatement
	stmt.writef("SELECT min(%[1]s), max(%[1]s), count(*) > 0 FROM %[2]s ", timeColumn, reportSources[q.Entity])
	if err := stmt.writeWhere(q, column); err != nil {
		return nil, nil, false, err
	}
	err = extctx.GetDb(ctx, r.pool).QueryRow(ctx, stmt.sb.String(), stmt.args...).Scan(&first, &last, &hasRows)
	if err != nil {
		return nil, nil, false, fmt.Errorf("querying report range: %w", err)
	}
	return first, last, hasRows, nil
}

// LoadReportCells computes the aggregation; without groups it always returns one cell.
func (r *ReportQueryRepository) LoadReportCells(ctx context.Context, q *model.ReportAggregate) ([]model.ReportCell, error) {
	stmt, err := buildReportStatement(q)
	if err != nil {
		return nil, err
	}
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, stmt.sb.String(), stmt.args...)
	if err != nil {
		return nil, fmt.Errorf("querying report cells: %w", err)
	}
	cells, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (model.ReportCell, error) {
		cell := model.ReportCell{Keys: make([]model.ReportCellKey, len(q.Groups))}
		targets := []any{&cell.Value, &cell.IsTruncated}
		for i := range cell.Keys {
			key := &cell.Keys[i]
			targets = append(targets, &key.Pos, &key.Label, &key.Ids, &key.Color, &key.IdProject, &key.IdIssuePublic)
		}
		return cell, row.Scan(targets...)
	})
	if err != nil {
		return nil, fmt.Errorf("collecting report cells: %w", err)
	}
	return cells, nil
}

// LoadReportCoverage counts the closed tasks of the block and those among them whose times are known.
// A task without a time of closing was closed between its creation and its last change.
func (r *ReportQueryRepository) LoadReportCoverage(ctx context.Context, q *model.ReportAggregate) (*model.ReportCoverage, error) {
	known := "iss.closed_at IS NOT NULL"
	if q.Measure.Field == constants.ReportMeasureCycleTime {
		known += " AND " + cycleTimeColumn.condition
	}
	var stmt reportStatement
	stmt.writef("SELECT count(*) FILTER (WHERE %s), count(*) FROM issues.issue iss WHERE iss.id_project = ANY(%s) AND %s ",
		known, stmt.arg(q.IdsProject), issueFinalCondition)
	filter := q.Issue
	filter.Periods = nil
	for _, period := range q.Issue.Periods {
		if period.Field != constants.ReportFieldClosedAt {
			filter.Periods = append(filter.Periods, period)
			continue
		}
		stmt.writef("AND (iss.closed_at IS NOT NULL ")
		stmt.writePeriod("iss.closed_at", period)
		stmt.writef("OR iss.closed_at IS NULL ")
		stmt.writePeriod("iss.update_at", model.FilterPeriod{From: period.From})
		stmt.writePeriod("iss.create_at", model.FilterPeriod{To: period.To})
		stmt.writef(") ")
	}
	if err := stmt.writeFilter(&filter); err != nil {
		return nil, err
	}
	if q.Entity == constants.ReportEntityTrack {
		stmt.writef("AND EXISTS (SELECT 1 FROM issues.track trk WHERE trk.id_issue = iss.id_issue ")
		stmt.writeTrackFilter(q)
		stmt.writef(") ")
	}
	coverage := &model.ReportCoverage{}
	err := extctx.GetDb(ctx, r.pool).QueryRow(ctx, stmt.sb.String(), stmt.args...).Scan(&coverage.Counted, &coverage.Total)
	if err != nil {
		return nil, fmt.Errorf("querying report coverage: %w", err)
	}
	return coverage, nil
}

func reportMeasureOf(q *model.ReportAggregate) (reportMeasureColumn, error) {
	column, isKnown := reportMeasureColumns[q.Entity][q.Measure]
	if !isKnown {
		return column, fmt.Errorf("no SQL for measure %q %q of %q", q.Measure.Op, q.Measure.Field, q.Entity)
	}
	return column, nil
}

// buildReportStatement ranks the groups and aggregates the cells from the same source rows.
func buildReportStatement(q *model.ReportAggregate) (*reportStatement, error) {
	column, err := reportMeasureOf(q)
	if err != nil {
		return nil, err
	}
	stmt := &reportStatement{}
	aggregate := reportAggregates[q.Measure.Op]
	columns := []string{column.expr + " AS v"}
	joins := []string{}
	groupings := make([]reportGrouping, len(q.Groups))
	// The projects must stay the first argument.
	projects := stmt.arg(q.IdsProject)
	for i, group := range q.Groups {
		grouping := reportGrouping{alias: fmt.Sprintf("g%d", i), group: group}
		if timeColumn, isTime := reportTimeColumns[group.Field]; isTime {
			grouping.isTime = true
			columns = append(columns, fmt.Sprintf("%s AS %s_pos", stmt.bucket(timeColumn, group.Bounds), grouping.alias))
		} else {
			dimension, isKnown := reportDimensions[group.Field]
			if !isKnown {
				return nil, fmt.Errorf("no SQL for group field %q", group.Field)
			}
			grouping.dimension = dimension
			columns = append(columns, grouping.sourceColumns()...)
			joins = append(joins, grouping.expand(dimension.join))
		}
		groupings[i] = grouping
	}

	stmt.writef("WITH src AS (SELECT %s FROM %s %s ", strings.Join(columns, ", "), reportSources[q.Entity], strings.Join(joins, " "))
	if err := stmt.writeWhere(q, column); err != nil {
		return nil, err
	}
	for _, grouping := range groupings {
		if grouping.group.Field == constants.ReportFieldTag && q.ShownTags != nil {
			stmt.writeColumnSet(grouping.alias+"_t.id_tag", *q.ShownTags)
		}
	}
	stmt.writef(") ")
	if len(groupings) == 0 {
		stmt.writef("SELECT %s, false FROM src", aggregate)
		return stmt, nil
	}

	positions := []string{}
	cellJoins, keyJoins, kept, truncated := "", "", "", "false"
	keyColumns := ""
	for _, grouping := range groupings {
		alias := grouping.alias
		positions = append(positions, alias+"_pos")
		if grouping.isTime {
			keyColumns += fmt.Sprintf(", c.%s_pos, NULL::text, NULL::bigint[], NULL::text, NULL::bigint, NULL::bigint", alias)
			continue
		}
		canMerge := q.Measure.IsAdditive() && grouping.group.Field != constants.ReportFieldTag
		stmt.writeGroups(grouping, aggregate, canMerge)
		cellJoins += fmt.Sprintf(" JOIN %[1]s ON %[1]s.%[1]s_key = src.%[1]s_key", alias)
		kept += fmt.Sprintf(" AND %s_pos IS NOT NULL", alias)
		truncated += fmt.Sprintf(" OR EXISTS (SELECT 1 FROM %[1]s WHERE %[1]s_pos IS NULL)", alias)
		keyJoins += fmt.Sprintf(" LEFT JOIN %[1]s ON %[1]s.%[1]s_pos = c.%[1]s_pos AND c.%[1]s_pos < %[2]d", alias, model.ReportPosOther)
		keyColumns += fmt.Sprintf(", c.%[1]s_pos, %[1]s.label, %[1]s.ids, %[2]s, %[1]s.id_project, %[1]s.id_issue_public", alias, grouping.color(projects))
	}
	by := strings.Join(positions, ", ")
	stmt.writef(", c AS (SELECT %[1]s, %[2]s AS value FROM src%[3]s WHERE true%[4]s GROUP BY %[1]s) ", by, aggregate, cellJoins, kept)
	stmt.writef("SELECT c.value, %s%s FROM c%s ORDER BY c.%s", truncated, keyColumns, keyJoins, strings.Join(positions, ", c."))
	return stmt, nil
}

// reportGrouping is one group of a statement with its alias.
type reportGrouping struct {
	alias     string
	group     model.ReportAggregateGroup
	dimension reportDimension
	isTime    bool
}

func (g reportGrouping) expand(sql string) string {
	return strings.ReplaceAll(sql, "%[1]s", g.alias)
}

// sourceColumns prefixes the key, so rows without a value still join on equality.
func (g reportGrouping) sourceColumns() []string {
	key := g.expand(g.dimension.key)
	project, public := "NULL::bigint", "NULL::bigint"
	if g.group.Field == constants.ReportFieldIssue {
		project, public = "iss.id_project", "iss.id_issue_public"
	}
	return []string{
		fmt.Sprintf("COALESCE('v' || %s, 'n') AS %s_key", key, g.alias),
		fmt.Sprintf("%s AS %s_label", g.expand(g.dimension.label), g.alias),
		fmt.Sprintf("%s AS %s_id", g.expand(g.dimension.id), g.alias),
		fmt.Sprintf("%s AS %s_project", project, g.alias),
		fmt.Sprintf("%s AS %s_public", public, g.alias),
	}
}

func (g reportGrouping) color(projects string) string {
	if g.group.Field != constants.ReportFieldSeverity {
		return "NULL::text"
	}
	return fmt.Sprintf(`(SELECT sev.color::text FROM projects.project_issue_severity psv JOIN issues.severity sev ON sev.id_severity = psv.id_severity
		WHERE psv.id_project = ANY(%s) AND 'v' || lower(sev.title) = %s.%s_key ORDER BY psv.id_project, sev.id_severity LIMIT 1)`, projects, g.alias, g.alias)
}

// writeGroups adds the group list with positions; a group left out has none.
func (s *reportStatement) writeGroups(g reportGrouping, aggregate string, canMerge bool) {
	label := "max(%[1]s_label)"
	if g.dimension.isNamed {
		label = "mode() WITHIN GROUP (ORDER BY %[1]s_label)"
	}
	order := "rank"
	if g.group.IsLabelOrdered {
		order = "lower(label), label, %[1]s_key"
	}
	rest := "NULL"
	if canMerge {
		rest = fmt.Sprint(model.ReportPosOther)
	}
	limit := s.arg(g.group.Limit)
	s.sb.WriteString(g.expand(`, %[1]s AS (
		SELECT *, CASE
			WHEN %[1]s_key = 'n' THEN ` + fmt.Sprint(model.ReportPosNull) + `
			WHEN rank <= ` + limit + ` THEN row_number() OVER (PARTITION BY %[1]s_key = 'n', rank <= ` + limit + ` ORDER BY ` + order + `)
			ELSE ` + rest + ` END AS %[1]s_pos
		FROM (
			SELECT *, row_number() OVER (PARTITION BY %[1]s_key = 'n' ORDER BY total DESC NULLS LAST, lower(label), label, %[1]s_key) AS rank
			FROM (
				SELECT %[1]s_key, ` + label + ` AS label, array_remove(array_agg(DISTINCT %[1]s_id), NULL) AS ids,
					max(%[1]s_project) AS id_project, max(%[1]s_public) AS id_issue_public, ` + aggregate + ` AS total
				FROM src GROUP BY %[1]s_key
			) totals
		) ranked
	)`))
}

func (s *reportStatement) bucket(column string, bounds []time.Time) string {
	if len(bounds) == 0 {
		return fmt.Sprint(model.ReportPosNull)
	}
	return fmt.Sprintf("CASE WHEN %[1]s IS NULL THEN %[2]d ELSE width_bucket(%[1]s, %[3]s::timestamp[]) END", column, model.ReportPosNull, s.arg(bounds))
}

// writeWhere expects the projects to be the first argument.
func (s *reportStatement) writeWhere(q *model.ReportAggregate, column reportMeasureColumn) error {
	if len(s.args) == 0 {
		s.arg(q.IdsProject)
	}
	s.writef("WHERE iss.id_project = ANY($1) ")
	if column.condition != "" {
		s.writef("AND %s ", column.condition)
	}
	if q.NeedsClosedTime() {
		s.writef("AND %s ", reportClosedCondition)
	}
	s.writeTrackFilter(q)
	return s.writeFilter(&q.Issue)
}

func (s *reportStatement) writeTrackFilter(q *model.ReportAggregate) {
	for _, users := range q.Users {
		s.writeColumnSet("trk.id_user", users)
	}
	s.writePeriod("trk.start_at", q.StartAt)
}
