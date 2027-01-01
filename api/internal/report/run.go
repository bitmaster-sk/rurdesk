package report

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// pgQueryCanceled is also the code of an expired statement_timeout.
const pgQueryCanceled = "57014"

var errOutOfTime = errors.New("out of time")

// queryRun is the computation of one request; all its blocks share the instant and the names.
type queryRun struct {
	service    *Service
	conn       *pgxpool.Conn
	req        *model.ReportQueryReq
	idsProject []int64
	now        time.Time
	deadline   time.Time
	zone       *time.Location
	names      nameIds
	blocks     []blockRun
}

type blockRun struct {
	model.ReportBlock
	values []fieldValue
}

func (r *queryRun) loadNames(ctx context.Context) error {
	wanted := map[string][]string{}
	for _, block := range r.blocks {
		for _, item := range block.values {
			for _, name := range item.value.Names {
				if !slices.Contains(wanted[item.field], name) {
					wanted[item.field] = append(wanted[item.field], name)
				}
			}
		}
	}
	r.names = nameIds{}
	if len(wanted) == 0 {
		return nil
	}
	stepDeadline, _ := r.stepDeadline()
	err := extctx.RunInReadTx(ctx, r.conn, func(ctx context.Context) error {
		for field, names := range wanted {
			if err := r.limitStatement(ctx, stepDeadline); err != nil {
				return err
			}
			found, err := r.service.queryRepo.LoadReportNames(ctx, r.idsProject, field, names)
			if err != nil {
				return err
			}
			r.names[field] = found
		}
		return nil
	})
	if ctx.Err() == nil && isTimeout(err) {
		return errs.ErrReportBusy
	}
	return err
}

// stepDeadline ends a block, or the names, by its own limit or by the rest of the budget.
func (r *queryRun) stepDeadline() (deadline time.Time, isShortened bool) {
	deadline = time.Now().Add(r.service.limits.BlockTimeout)
	if r.deadline.Before(deadline) {
		return r.deadline, true
	}
	return deadline, false
}

// limitStatement gives the next statement the rest of the time; under 1 ms there is none,
// because zero would switch the limit off.
func (r *queryRun) limitStatement(ctx context.Context, deadline time.Time) error {
	rest := time.Until(deadline)
	if rest < time.Millisecond {
		return errOutOfTime
	}
	return r.service.queryRepo.LimitStatement(ctx, rest)
}

func isTimeout(err error) bool {
	var pgErr *pgconn.PgError
	return errors.Is(err, errOutOfTime) || (errors.As(err, &pgErr) && pgErr.Code == pgQueryCanceled)
}

func (r *queryRun) runBlock(ctx context.Context, block blockRun) (*model.ReportResult, error) {
	result := newResult(block.ReportBlock)
	conditions := resolveConditions(block.values, r.names, r.now, r.zone)
	if len(conditions.unknown) > 0 {
		result.Warnings = append(result.Warnings, model.ReportWarning{Code: constants.ReportWarningUnknownValue, Values: conditions.unknown})
	}
	aggregate := newAggregate(block.Query, r.idsProject)
	conditions.apply(aggregate)

	deadline, isShortened := r.stepDeadline()
	if time.Until(deadline) < time.Millisecond {
		return failBudget(result), nil
	}
	err := extctx.RunInReadTx(ctx, r.conn, func(ctx context.Context) error {
		return r.compute(ctx, block.Query, aggregate, conditions, deadline, result)
	})
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if errors.Is(err, errTooManyBuckets) {
		return failResult(result, constants.ReportErrorTooManyBuckets,
			fmt.Sprintf("the period has more than %d buckets; choose a coarser bucket or a shorter period", constants.ReportMaxBuckets)), nil
	}
	if isTimeout(err) {
		if isShortened {
			return failBudget(result), nil
		}
		return failResult(result, constants.ReportErrorTimeout, "the block took too long; narrow it down"), nil
	}
	if err != nil {
		extctx.GetLogger(ctx).Error().Err(err).Str("block", block.Id).Msg("computing report block")
		return failResult(result, constants.ReportErrorInternal, "the block could not be computed"), nil
	}
	return result, nil
}

func failBudget(result *model.ReportResult) *model.ReportResult {
	return failResult(result, constants.ReportErrorBudget, "the report ran out of time before this block; narrow it down or use fewer blocks")
}

func (r *queryRun) compute(
	ctx context.Context, query *model.ReportQuery, aggregate *model.ReportAggregate, conditions *blockConditions,
	deadline time.Time, result *model.ReportResult,
) error {
	if aggregate.NeedsClosedTime() {
		if err := r.limitStatement(ctx, deadline); err != nil {
			return err
		}
		coverage, err := r.service.queryRepo.LoadReportCoverage(ctx, aggregate)
		if err != nil {
			return err
		}
		result.Coverage = coverage
	}
	if err := r.limitStatement(ctx, deadline); err != nil {
		return err
	}
	var axis *timeAxis
	if len(query.GroupBy) > 0 && query.GroupBy[0].Bucket != "" {
		var hasRows bool
		var err error
		axis, hasRows, err = r.axis(ctx, query.GroupBy[0], aggregate, conditions)
		if err != nil || !hasRows {
			return err
		}
		aggregate.Groups[0].Bounds = axis.bounds
		if err := r.limitStatement(ctx, deadline); err != nil {
			return err
		}
	}
	cells, err := r.service.queryRepo.LoadReportCells(ctx, aggregate)
	if err != nil {
		return err
	}
	if axis != nil {
		return fillTimeAxis(result, query, axis, cells)
	}
	for _, cell := range cells {
		row := model.ReportRow{Keys: []model.ReportKey{}, Value: cell.Value}
		for _, key := range cell.Keys {
			row.Keys = append(row.Keys, keyOf(key))
		}
		appendRow(result, cell, row)
	}
	return nil
}

// axis covers the period of the block; an open side ends with the data, but never before now.
func (r *queryRun) axis(
	ctx context.Context, group model.ReportGroup, aggregate *model.ReportAggregate, conditions *blockConditions,
) (axis *timeAxis, hasRows bool, err error) {
	period := conditions.periods[group.Field]
	from, to := period.From, period.To
	if from.IsZero() || to.IsZero() {
		first, last, hasRows, err := r.service.queryRepo.LoadReportRange(ctx, aggregate, group.Field)
		if err != nil || !hasRows {
			return nil, false, err
		}
		if first == nil || last == nil {
			return &timeAxis{}, true, nil
		}
		if from.IsZero() {
			from = *first
		}
		if to.IsZero() {
			to = r.now
			if last.After(r.now) {
				to = *last
			}
		}
	}
	axis, err = buildTimeAxis(group.Bucket, from, to, r.zone)
	return axis, err == nil, err
}

func newAggregate(query *model.ReportQuery, idsProject []int64) *model.ReportAggregate {
	aggregate := &model.ReportAggregate{Entity: query.Entity, IdsProject: idsProject, Measure: query.Measure}
	for i, group := range query.GroupBy {
		aggregateGroup := model.ReportAggregateGroup{Field: group.Field, Limit: constants.ReportMaxSeries}
		if i == 0 {
			aggregateGroup.Limit = query.Limit
			aggregateGroup.IsLabelOrdered = query.Order == constants.ReportOrderLabel
		}
		aggregate.Groups = append(aggregate.Groups, aggregateGroup)
	}
	return aggregate
}

// fillTimeAxis adds the buckets without data to every series; without any data it adds none.
func fillTimeAxis(result *model.ReportResult, query *model.ReportQuery, axis *timeAxis, cells []model.ReportCell) error {
	if len(cells) == 0 {
		return nil
	}
	var empty *float64
	if query.Measure.IsAdditive() {
		empty = new(float64)
	}

	series := []model.ReportCellKey{}
	byPosition := map[[2]int]model.ReportCell{}
	for _, cell := range cells {
		position := [2]int{cell.Keys[0].Pos}
		if len(cell.Keys) > 1 {
			key := cell.Keys[1]
			position[1] = key.Pos
			if !slices.ContainsFunc(series, func(known model.ReportCellKey) bool { return known.Pos == key.Pos }) {
				series = append(series, key)
			}
		}
		if position[0] != model.ReportPosNull && (position[0] < 1 || position[0] > len(axis.labels)) {
			return fmt.Errorf("time bucket %d is outside the axis of %d", position[0], len(axis.labels))
		}
		byPosition[position] = cell
	}
	slices.SortFunc(series, func(a, b model.ReportCellKey) int { return a.Pos - b.Pos })

	addRow := func(time model.ReportKey, position int, key *model.ReportCellKey, isFilled bool) {
		row := model.ReportRow{Keys: []model.ReportKey{time}, Value: empty}
		coordinates := [2]int{position}
		if key != nil {
			row.Keys = append(row.Keys, keyOf(*key))
			coordinates[1] = key.Pos
		}
		cell, hasCell := byPosition[coordinates]
		if hasCell {
			row.Value = cell.Value
		}
		if hasCell || isFilled {
			appendRow(result, cells[0], row)
		}
	}
	addPosition := func(time model.ReportKey, position int, isFilled bool) {
		if len(query.GroupBy) == 1 {
			addRow(time, position, nil, isFilled)
			return
		}
		for i := range series {
			addRow(time, position, &series[i], isFilled)
		}
	}
	for i, label := range axis.labels {
		addPosition(model.ReportKey{Label: label, Ids: []int64{}, From: &axis.bounds[i], To: &axis.bounds[i+1]}, i+1, true)
	}
	addPosition(model.ReportKey{Ids: []int64{}, IsNull: true}, model.ReportPosNull, false)
	return nil
}

func appendRow(result *model.ReportResult, cell model.ReportCell, row model.ReportRow) {
	for _, key := range row.Keys {
		result.HasOther = result.HasOther || key.IsOther
	}
	result.IsTruncated = cell.IsTruncated
	result.Rows = append(result.Rows, row)
}

func failResult(result *model.ReportResult, code, message string) *model.ReportResult {
	result.Status = constants.ReportStatusError
	result.Error = &model.ReportResultError{Code: code, Message: message}
	result.Rows = []model.ReportRow{}
	result.Coverage = nil
	return result
}

func keyOf(cell model.ReportCellKey) model.ReportKey {
	key := model.ReportKey{Ids: []int64{}}
	switch cell.Pos {
	case model.ReportPosNull:
		key.IsNull = true
		return key
	case model.ReportPosOther:
		key.IsOther = true
		return key
	}
	if cell.Label != nil {
		key.Label = *cell.Label
	}
	if cell.Color != nil {
		key.Color = *cell.Color
	}
	if len(cell.Ids) > 0 {
		key.Ids = cell.Ids
	}
	key.IdProject = cell.IdProject
	key.IdIssuePublic = cell.IdIssuePublic
	return key
}
