package service

import (
	"context"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"

	"github.com/jackc/pgx/v5/pgxpool"
)

type SeverityService struct {
	pool         *pgxpool.Pool
	severityRepo *repository.SeverityRepository
}

func NewSeverityService(pool *pgxpool.Pool, severityRepo *repository.SeverityRepository) *SeverityService {
	return &SeverityService{pool: pool, severityRepo: severityRepo}
}

// UpdateSeverity mirrors StateService.UpdateState.
func (s *SeverityService) UpdateSeverity(ctx context.Context, req model.EditSeverityReq) (*model.Severity, error) {
	var severity *model.Severity
	err := extctx.RunInTx(ctx, s.pool, func(ctx context.Context) error {
		var err error
		severity, err = s.severityRepo.LoadSeverity(ctx, req.IdProject, req.IdSeverity)
		if err != nil {
			return err
		}
		if severity.Protected {
			if err := s.replaceWithCopy(ctx, severity); err != nil {
				return err
			}
		}
		severity.Title = req.Title
		severity.Color = req.Color
		severity.OrderRank = req.OrderRank
		if _, err := s.severityRepo.UpdateSeverity(ctx, severity); err != nil {
			return err
		}
		return s.severityRepo.UpdateProjectSeverity(ctx, severity)
	})
	if err != nil {
		return nil, err
	}
	return severity, nil
}

// replaceWithCopy swaps the shared severity for a copy of it in the project and turns severity into that copy.
func (s *SeverityService) replaceWithCopy(ctx context.Context, severity *model.Severity) error {
	idShared := severity.IdSeverity
	if err := s.severityRepo.DeleteProjectSeverity(ctx, severity); err != nil {
		return err
	}
	if _, err := s.severityRepo.InsertSeverity(ctx, severity); err != nil {
		return err
	}
	if err := s.severityRepo.InsertProjectSeverity(ctx, severity); err != nil {
		return err
	}
	return s.repointReferences(ctx, severity.IdProject, idShared, &severity.IdSeverity)
}

// repointReferences moves the project's issues and default to another severity, or to none.
func (s *SeverityService) repointReferences(ctx context.Context, idProject, idSeverity int64, target *int64) error {
	if err := s.severityRepo.ReassignIssuesSeverity(ctx, idProject, idSeverity, target); err != nil {
		return err
	}
	return s.severityRepo.RepointProjectDefaultSeverity(ctx, idProject, idSeverity, target)
}

// DeleteWithMigration mirrors StateService.DeleteWithMigration (no agent phase map).
func (s *SeverityService) DeleteWithMigration(ctx context.Context, idProject, idSeverity int64, migrateTo *int64, unassign bool) error {
	return extctx.RunInTx(ctx, s.pool, func(ctx context.Context) error {
		severity, err := s.severityRepo.LoadSeverity(ctx, idProject, idSeverity)
		if err != nil {
			return err
		}
		usage, err := s.severityRepo.LoadSeverityUsage(ctx, idProject, idSeverity)
		if err != nil {
			return err
		}
		isInUse := usage.Issues > 0 || usage.IsProjectDefault
		if isInUse && migrateTo == nil && !unassign {
			return errs.ErrSeverityInUse
		}
		var target *int64
		if migrateTo != nil {
			if *migrateTo == idSeverity {
				return errs.ErrInvalidSeverityMigrationTarget
			}
			if _, err := s.severityRepo.LoadSeverity(ctx, idProject, *migrateTo); err != nil {
				return fmt.Errorf("%w: %v", errs.ErrInvalidSeverityMigrationTarget, err)
			}
			target = migrateTo
		}
		if err := s.repointReferences(ctx, idProject, idSeverity, target); err != nil {
			return err
		}
		if err := s.severityRepo.DeleteProjectSeverity(ctx, severity); err != nil {
			return err
		}
		if !severity.Protected && usage.Mappings <= 1 {
			return s.severityRepo.DeleteSeverity(ctx, idSeverity)
		}
		return nil
	})
}
