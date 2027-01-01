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

type StateService struct {
	pool      *pgxpool.Pool
	stateRepo *repository.StateRepository
	issueRepo *repository.IssueRepository
}

func NewStateService(pool *pgxpool.Pool, stateRepo *repository.StateRepository, issueRepo *repository.IssueRepository) *StateService {
	return &StateService{pool: pool, stateRepo: stateRepo, issueRepo: issueRepo}
}

// UpdateState changes a state of a project. A protected state is shared by projects, so the project
// gets its own copy, which takes over everything in the project that referenced the shared one.
func (s *StateService) UpdateState(ctx context.Context, req model.EditStateReq) (*model.State, error) {
	var state *model.State
	err := extctx.RunInTx(ctx, s.pool, func(ctx context.Context) error {
		var err error
		state, err = s.stateRepo.LoadState(ctx, req.IdProject, req.IdState)
		if err != nil {
			return err
		}
		if state.Protected {
			if err := s.replaceWithCopy(ctx, state); err != nil {
				return err
			}
		}
		state.Name = req.Name
		state.Start = req.Start
		state.Final = req.Final
		state.OrderRank = req.OrderRank
		if _, err := s.stateRepo.UpdateState(ctx, state); err != nil {
			return err
		}
		return s.stateRepo.UpdateProjectState(ctx, state)
	})
	if err != nil {
		return nil, err
	}
	return state, nil
}

// replaceWithCopy swaps the shared state for a copy of it in the project and turns state into that copy.
func (s *StateService) replaceWithCopy(ctx context.Context, state *model.State) error {
	idShared := state.IdState
	if err := s.stateRepo.DeleteProjectState(ctx, state); err != nil {
		return err
	}
	if _, err := s.stateRepo.InsertState(ctx, state); err != nil {
		return err
	}
	if err := s.stateRepo.InsertProjectState(ctx, state); err != nil {
		return err
	}
	return s.repointReferences(ctx, state.IdProject, idShared, &state.IdState)
}

// repointReferences moves the project's issues, default and agent phases to another state, or to none.
func (s *StateService) repointReferences(ctx context.Context, idProject, idState int64, target *int64) error {
	if err := s.issueRepo.ReassignIssuesState(ctx, idProject, idState, target); err != nil {
		return err
	}
	if err := s.stateRepo.RepointProjectDefaultState(ctx, idProject, idState, target); err != nil {
		return err
	}
	return s.stateRepo.RepointAgentPhaseState(ctx, idProject, idState, target)
}

// DeleteWithMigration deletes a state from a project; anything still
// referencing it (issues, project default, agent phases) requires an explicit
// intent — migrateTo repoints, unassign NULLs.
func (s *StateService) DeleteWithMigration(ctx context.Context, idProject, idState int64, migrateTo *int64, unassign bool) error {
	return extctx.RunInTx(ctx, s.pool, func(ctx context.Context) error {
		// pgx.ErrNoRows when the state is not mapped to this project (→ 404)
		state, err := s.stateRepo.LoadState(ctx, idProject, idState)
		if err != nil {
			return err
		}
		usage, err := s.stateRepo.LoadStateUsage(ctx, idProject, idState)
		if err != nil {
			return err
		}
		// gating on issues alone would silently null a default/phase reference
		isInUse := usage.Issues > 0 || usage.IsProjectDefault || usage.AgentPhases > 0
		if isInUse && migrateTo == nil && !unassign {
			return errs.ErrStateInUse
		}
		var target *int64
		if migrateTo != nil {
			if *migrateTo == idState {
				return errs.ErrInvalidStateMigrationTarget
			}
			// LoadState's project join rejects cross-project targets
			if _, err := s.stateRepo.LoadState(ctx, idProject, *migrateTo); err != nil {
				return fmt.Errorf("%w: %v", errs.ErrInvalidStateMigrationTarget, err)
			}
			target = migrateTo
		}

		if err := s.repointReferences(ctx, idProject, idState, target); err != nil {
			return err
		}
		if err := s.stateRepo.DeleteProjectState(ctx, state); err != nil {
			return err
		}
		// protected rows are shared; Mappings > 1 means another project's issues
		// would be nulled by the FK
		if !state.Protected && usage.Mappings <= 1 {
			return s.stateRepo.DeleteState(ctx, idState)
		}
		return nil
	})
}
