package repository

import (
	"context"
	"errors"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ReportRepository struct {
	pool *pgxpool.Pool
	agentRunChangeReporter
}

func NewReportRepository(pool *pgxpool.Pool, agentRunChanges AgentRunChangeListener) *ReportRepository {
	return &ReportRepository{pool: pool, agentRunChangeReporter: agentRunChangeReporter{listener: agentRunChanges}}
}

func (r *ReportRepository) InsertReport(ctx context.Context, report *model.Report) (int64, error) {
	var idReport int64
	err := extctx.GetDb(ctx, r.pool).QueryRow(ctx, `
		INSERT INTO issues.report(id_project, name, description, definition, is_shared, create_by, update_by)
		VALUES($1, $2, $3, $4, $5, $6, $6)
		RETURNING id_report
	`, report.IdProject, report.Name, report.Description, report.Definition, report.IsShared, report.CreateBy).Scan(&idReport)
	if err != nil {
		return 0, fmt.Errorf("inserting report: %w", err)
	}
	return idReport, nil
}

// LoadReports lists the shared reports and those of the user, without definitions.
func (r *ReportRepository) LoadReports(ctx context.Context, idProject, idUser int64) ([]*model.Report, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT rep.id_report, rep.id_project, rep.name, rep.description, rep.is_shared, rep.create_by, usr.name AS create_by_name, rep.update_at
		FROM issues.report rep JOIN users.user usr ON usr.id_user = rep.create_by
		WHERE rep.id_project = $1 AND (rep.is_shared OR rep.create_by = $2)
		ORDER BY rep.is_shared DESC, lower(rep.name), rep.id_report
	`, idProject, idUser)
	if err != nil {
		return nil, fmt.Errorf("querying reports: %w", err)
	}
	reports, err := pgx.CollectRows(rows, pgx.RowToAddrOfStructByNameLax[model.Report])
	if err != nil {
		return nil, fmt.Errorf("collecting reports: %w", err)
	}
	return reports, nil
}

func (r *ReportRepository) CountReportsByCreator(ctx context.Context, idProject, idUser int64) (int, error) {
	var count int
	err := extctx.GetDb(ctx, r.pool).QueryRow(ctx, `
		SELECT count(*) FROM issues.report WHERE id_project = $1 AND create_by = $2
	`, idProject, idUser).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("counting reports: %w", err)
	}
	return count, nil
}

func (r *ReportRepository) LoadReport(ctx context.Context, idReport int64) (*model.Report, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT rep.id_report, rep.id_project, rep.name, rep.description, rep.definition, rep.is_shared, rep.create_by, usr.name AS create_by_name, rep.update_at
		FROM issues.report rep JOIN users.user usr ON usr.id_user = rep.create_by
		WHERE rep.id_report = $1
	`, idReport)
	if err != nil {
		return nil, fmt.Errorf("querying report: %w", err)
	}
	report, err := pgx.CollectOneRow(rows, pgx.RowToAddrOfStructByName[model.Report])
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	if err != nil {
		return nil, fmt.Errorf("collecting report: %w", err)
	}
	return report, nil
}

// UpdateReport writes only the fields that are set. It returns false when no report matches the request.
func (r *ReportRepository) UpdateReport(ctx context.Context, idReport, idUser int64, req *model.EditReportReq) (bool, error) {
	tag, err := extctx.GetDb(ctx, r.pool).Exec(ctx, `
		UPDATE issues.report
		SET name = COALESCE($2, name), description = COALESCE($3, description), definition = COALESCE($4::jsonb, definition),
		    is_shared = COALESCE($5, is_shared), update_at = (now() at time zone 'utc'), update_by = $6
		WHERE id_report = $1 AND ($7::timestamp IS NULL OR update_at = $7)
	`, idReport, req.Name, req.Description, req.Definition, req.IsShared, idUser, req.UpdateAt)
	if err != nil {
		return false, fmt.Errorf("updating report: %w", err)
	}
	isUpdated := tag.RowsAffected() > 0
	if isUpdated && (req.Name != nil || req.IsShared != nil) {
		r.agentRunsChanged(ctx, AgentRunChange{IdsReport: []int64{idReport}})
	}
	return isUpdated, nil
}

func (r *ReportRepository) DeleteReport(ctx context.Context, idReport int64) error {
	if _, err := extctx.GetDb(ctx, r.pool).Exec(ctx, `DELETE FROM issues.report WHERE id_report = $1`, idReport); err != nil {
		return fmt.Errorf("deleting report: %w", err)
	}
	return nil
}
