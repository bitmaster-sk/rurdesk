package report

import (
	"context"
	"errors"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5"
)

// Validate checks a definition the way a write does.
func (s *Service) Validate(body []byte) error {
	return parseValidation(body)
}

func (s *Service) LoadReports(ctx context.Context, idUser, idProject int64) ([]*model.Report, error) {
	if !s.acl.CanReadProject(ctx, idUser, idProject) {
		return nil, errs.ErrForbidden
	}
	return s.reportRepo.LoadReports(ctx, idProject, idUser)
}

// LoadReport returns a report the user may see; any other looks like a missing one.
func (s *Service) LoadReport(ctx context.Context, idUser, idReport int64) (*model.Report, error) {
	report, err := s.reportRepo.LoadReport(ctx, idReport)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errs.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	isVisible := report.IsShared || report.CreateBy == idUser
	if !isVisible || !s.acl.CanReadProject(ctx, idUser, report.IdProject) {
		return nil, errs.ErrNotFound
	}
	return report, nil
}

func (s *Service) CreateReport(ctx context.Context, idUser int64, body []byte) (*model.Report, error) {
	report, err := parseNewReport(body)
	if err != nil {
		return nil, err
	}
	if !s.acl.CanCreateIssue(ctx, idUser, report.IdProject) {
		return nil, errs.ErrForbidden
	}
	owned, err := s.reportRepo.CountReportsByCreator(ctx, report.IdProject, idUser)
	if err != nil {
		return nil, err
	}
	if owned >= constants.ReportMaxPerAuthor {
		return nil, errs.ErrReportLimit
	}
	report.CreateBy = idUser
	idReport, err := s.reportRepo.InsertReport(ctx, report)
	if err != nil {
		return nil, err
	}
	return s.reportRepo.LoadReport(ctx, idReport)
}

func (s *Service) UpdateReport(ctx context.Context, idUser, idReport int64, body []byte) (*model.Report, error) {
	if err := s.requireManageable(ctx, idUser, idReport); err != nil {
		return nil, err
	}
	req, err := parseEditReport(body)
	if err != nil {
		return nil, err
	}
	isUpdated, err := s.reportRepo.UpdateReport(ctx, idReport, idUser, req)
	if err != nil {
		return nil, err
	}
	if !isUpdated && req.UpdateAt != nil {
		return nil, errs.ErrReportChanged
	}
	updated, err := s.reportRepo.LoadReport(ctx, idReport)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errs.ErrNotFound
	}
	return updated, err
}

func (s *Service) DeleteReport(ctx context.Context, idUser, idReport int64) error {
	if err := s.requireManageable(ctx, idUser, idReport); err != nil {
		return err
	}
	return s.reportRepo.DeleteReport(ctx, idReport)
}

// requireManageable lets the author and, for a shared report, an owner of the project through.
func (s *Service) requireManageable(ctx context.Context, idUser, idReport int64) error {
	report, err := s.LoadReport(ctx, idUser, idReport)
	if err != nil {
		return err
	}
	if report.CreateBy != idUser && !s.acl.CanUpdateProject(ctx, idUser, report.IdProject) {
		return errs.ErrForbidden
	}
	return nil
}
