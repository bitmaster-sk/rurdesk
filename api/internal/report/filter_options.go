package report

import (
	"context"

	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

// LoadFilterOptions lists the values the asked filter controls offer.
func (s *Service) LoadFilterOptions(ctx context.Context, idUser int64, body []byte) (map[string][]model.ReportFilterOption, error) {
	req, err := parseFilterOptions(body)
	if err != nil {
		return nil, err
	}
	if req.IdReport != nil {
		report, err := s.LoadReport(ctx, idUser, *req.IdReport)
		if err != nil {
			return nil, err
		}
		req.IdProject = &report.IdProject
	}
	meta, err := s.resolveProjects(ctx, idUser, &req.ReportTarget)
	if err != nil {
		return nil, err
	}
	idsProject := meta.IdsProject()
	options := map[string][]model.ReportFilterOption{}
	err = extctx.RunInReadTx(ctx, s.pool, func(ctx context.Context) error {
		if err := s.queryRepo.LimitStatement(ctx, s.limits.BlockTimeout); err != nil {
			return err
		}
		for _, control := range req.Controls {
			loaded, err := s.loadOptions(ctx, control, idsProject, meta)
			if err != nil {
				return err
			}
			options[control] = loaded
		}
		return nil
	})
	if ctx.Err() == nil && isTimeout(err) {
		return nil, errs.ErrReportBusy
	}
	if err != nil {
		return nil, err
	}
	return options, nil
}

func (s *Service) loadOptions(ctx context.Context, control string, idsProject []int64, meta *model.ReportMeta) ([]model.ReportFilterOption, error) {
	switch controlKind(control) {
	case kindProjects:
		options := []model.ReportFilterOption{}
		for _, project := range meta.ProjectsIncluded {
			options = append(options, model.ReportFilterOption{IdProject: project.IdProject, Name: project.Name})
		}
		return options, nil
	case kindUsers:
		return s.queryRepo.LoadReportUserFilterOptions(ctx, idsProject)
	default:
		return s.queryRepo.LoadReportFieldFilterOptions(ctx, idsProject, controlField(control))
	}
}
