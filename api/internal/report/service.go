package report

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Limits protect the database from reports.
type Limits struct {
	Wait         time.Duration // for a free slot and a connection together
	BlockTimeout time.Duration
	Budget       time.Duration // for all blocks of a request
	ProcessSlots int
}

// DefaultLimits leaves at least half of the pool to the rest of the application.
func DefaultLimits(pool *pgxpool.Pool) Limits {
	return Limits{
		Wait:         5 * time.Second,
		BlockTimeout: 5 * time.Second,
		Budget:       20 * time.Second,
		ProcessSlots: max(int(pool.Config().MaxConns)/2, 1),
	}
}

type Service struct {
	pool             *pgxpool.Pool
	queryRepo        *repository.ReportQueryRepository
	reportRepo       *repository.ReportRepository
	conversationRepo *repository.AgentConversationRepository
	projectRepo      *repository.ProjectRepository
	acl              *service.AclService
	catalog          *model.ReportCatalog
	limits           Limits
	limiter          *requestLimiter
}

func NewService(
	pool *pgxpool.Pool,
	queryRepo *repository.ReportQueryRepository,
	reportRepo *repository.ReportRepository,
	conversationRepo *repository.AgentConversationRepository,
	projectRepo *repository.ProjectRepository,
	acl *service.AclService,
	limits Limits,
) *Service {
	return &Service{
		pool: pool, queryRepo: queryRepo, reportRepo: reportRepo, conversationRepo: conversationRepo, projectRepo: projectRepo, acl: acl,
		catalog: buildCatalog(), limits: limits, limiter: newRequestLimiter(limits.ProcessSlots),
	}
}

func (s *Service) Catalog() *model.ReportCatalog {
	return s.catalog
}

// Query computes the blocks of a report over the projects the user may read.
func (s *Service) Query(ctx context.Context, idUser int64, body []byte) (*model.ReportQueryRes, error) {
	req, err := parseQuery(body, func(idReport int64) (*model.Report, error) { return s.LoadReport(ctx, idUser, idReport) })
	if err != nil {
		return nil, err
	}
	zone, err := loadZone(req.Tz)
	if err != nil {
		return nil, errs.ErrReportTimezoneInvalid
	}
	meta, err := s.resolveProjects(ctx, idUser, &req.ReportTarget)
	if err != nil {
		return nil, err
	}
	idsProject := meta.IdsProject()

	conn, release, err := s.acquire(ctx, idUser)
	if err != nil {
		return nil, err
	}
	defer release()

	now := time.Now().UTC()
	run := &queryRun{service: s, conn: conn, req: req, idsProject: idsProject, now: now, deadline: now.Add(s.limits.Budget), zone: zone}
	for _, block := range req.Definition.Blocks {
		if block.Query != nil && (req.IdsBlock == nil || slices.Contains(req.IdsBlock, block.Id)) {
			run.blocks = append(run.blocks, blockRun{ReportBlock: block, values: blockValues(req, block)})
		}
	}
	if err := run.loadNames(ctx); err != nil {
		return nil, err
	}
	res := &model.ReportQueryRes{Results: []*model.ReportResult{}, Meta: *meta}
	for _, block := range run.blocks {
		result, err := run.runBlock(ctx, block)
		if err != nil {
			return nil, err
		}
		res.Results = append(res.Results, result)
	}
	return res, nil
}

// acquire takes the slots and a connection, or reports busy after the wait limit.
func (s *Service) acquire(ctx context.Context, idUser int64) (conn *pgxpool.Conn, release func(), err error) {
	// Only the wait may use this context: one that ends during a query closes the connection.
	waitCtx, cancel := context.WithTimeout(ctx, s.limits.Wait)
	defer cancel()
	releaseSlots, err := s.limiter.acquire(waitCtx, idUser)
	if err == nil {
		conn, err = s.pool.Acquire(waitCtx)
		if err != nil {
			releaseSlots()
		}
	}
	switch {
	case err == nil:
		return conn, func() {
			conn.Release()
			releaseSlots()
		}, nil
	case ctx.Err() != nil:
		return nil, nil, ctx.Err()
	case waitCtx.Err() != nil:
		return nil, nil, errs.ErrReportBusy
	default:
		return nil, nil, fmt.Errorf("acquiring report connection: %w", err)
	}
}

func (s *Service) resolveProjects(ctx context.Context, idUser int64, req *model.ReportTarget) (*model.ReportMeta, error) {
	meta := &model.ReportMeta{ProjectsIncluded: []model.ReportProject{}}
	if req.IdProject != nil {
		if !s.acl.CanReadProject(ctx, idUser, *req.IdProject) {
			return nil, errs.ErrForbidden
		}
		project, err := s.projectRepo.LoadProject(ctx, *req.IdProject)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, errs.ErrNotFound
		}
		if err != nil {
			return nil, err
		}
		meta.ProjectsIncluded = append(meta.ProjectsIncluded, model.ReportProject{IdProject: project.IdProject, Name: project.Name})
		return meta, nil
	}

	visible, err := s.acl.LoadVisibleProjects(ctx, idUser)
	if err != nil {
		return nil, err
	}
	for _, project := range visible {
		if req.Scope.IsAll || slices.Contains(req.Scope.IdsProject, project.IdProject) {
			meta.ProjectsIncluded = append(meta.ProjectsIncluded, model.ReportProject{IdProject: project.IdProject, Name: project.Name})
		}
	}
	if req.Scope.IsAll {
		total, err := s.projectRepo.CountProjects(ctx)
		if err != nil {
			return nil, err
		}
		meta.IsLimited = total > len(visible)
		return meta, nil
	}
	requested := slices.Clone(req.Scope.IdsProject)
	slices.Sort(requested)
	meta.ProjectsExcludedCount = len(slices.Compact(requested)) - len(meta.ProjectsIncluded)
	return meta, nil
}

func newResult(block model.ReportBlock) *model.ReportResult {
	result := &model.ReportResult{
		Id:       block.Id,
		Status:   constants.ReportStatusOk,
		Warnings: []model.ReportWarning{},
		Columns:  []model.ReportColumn{},
		Rows:     []model.ReportRow{},
	}
	for _, group := range block.Query.GroupBy {
		result.Columns = append(result.Columns, model.ReportColumn{Kind: "group", Field: group.Field, Bucket: group.Bucket})
	}
	result.Columns = append(result.Columns, model.ReportColumn{Kind: "measure", Op: block.Query.Measure.Op, Field: block.Query.Measure.Field})
	return result
}
