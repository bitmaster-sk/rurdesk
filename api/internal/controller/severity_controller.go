package controller

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type SeverityController struct {
	projectRepo  *repository.ProjectRepository
	severityRepo *repository.SeverityRepository
	severitySvc  *service.SeverityService
	acl          *service.AclService
	pool         *pgxpool.Pool
}

func NewSeverityController(sr *repository.SeverityRepository, svc *service.SeverityService, acl *service.AclService, pr *repository.ProjectRepository, pool *pgxpool.Pool) *SeverityController {
	return &SeverityController{
		projectRepo:  pr,
		severityRepo: sr,
		severitySvc:  svc,
		acl:          acl,
		pool:         pool,
	}
}

func (sc *SeverityController) GetSeverities(c *gin.Context) {
	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)

	idsProject, err := sc.acl.LoadVisibleProjectIds(ctx, user.IdUser)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}
	if len(idsProject) == 0 {
		c.JSON(http.StatusOK, []*model.Severity{})
		return
	}
	severities, err := sc.severityRepo.LoadSeverities(ctx, idsProject)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, severities)
}

func (sc *SeverityController) CreateSeverity(c *gin.Context) {
	var dto model.CreateSeverityReq
	if err := c.ShouldBindJSON(&dto); err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}

	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)

	var severity *model.Severity
	err := extctx.RunInTx(ctx, sc.pool, func(ctx context.Context) error {
		if !sc.acl.CanCreateSeverity(ctx, user.IdUser, dto.IdProject) {
			return errs.ErrForbidden
		}
		sev := &model.Severity{
			IdProject: dto.IdProject,
			Title:     dto.Title,
			Color:     dto.Color,
			Protected: false,
		}
		var err error
		severity, err = sc.severityRepo.InsertSeverity(ctx, sev)
		if err != nil {
			return err
		}
		return sc.severityRepo.InsertProjectSeverity(ctx, severity)
	})
	if err == errs.ErrForbidden {
		_ = c.Error(err)
		c.Status(http.StatusForbidden)
		return
	}
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, severity)
}

func (sc *SeverityController) EditSeverity(c *gin.Context) {
	idSeverity, err := strconv.ParseInt(c.Param("idSeverity"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}

	var dto model.EditSeverityReq
	if err := c.ShouldBindJSON(&dto); err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	dto.IdSeverity = idSeverity

	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)

	if !sc.acl.CanUpdateSeverity(ctx, user.IdUser, dto.IdProject) {
		_ = c.Error(errs.ErrForbidden)
		c.Status(http.StatusForbidden)
		return
	}
	severity, err := sc.severitySvc.UpdateSeverity(ctx, dto)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, severity)
}

// GetSeverityUsage reports what still points at the severity, for the delete dialog.
func (sc *SeverityController) GetSeverityUsage(c *gin.Context) {
	idProject, err := strconv.ParseInt(c.Param("idProject"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	idSeverity, err := strconv.ParseInt(c.Param("idSeverity"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)
	if !sc.acl.CanDeleteSeverity(ctx, user.IdUser, idProject) {
		_ = c.Error(errs.ErrForbidden)
		c.Status(http.StatusForbidden)
		return
	}
	usage, err := sc.severityRepo.LoadSeverityUsage(ctx, idProject, idSeverity)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, usage)
}

func (sc *SeverityController) DeleteSeverity(c *gin.Context) {
	idProject, err := strconv.ParseInt(c.Param("idProject"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	idSeverity, err := strconv.ParseInt(c.Param("idSeverity"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)
	if !sc.acl.CanDeleteSeverity(ctx, user.IdUser, idProject) {
		_ = c.Error(errs.ErrForbidden)
		c.Status(http.StatusForbidden)
		return
	}

	var migrateTo *int64
	unassign := false
	if raw, hasIntent := c.GetQuery("migrateTo"); hasIntent {
		if raw == "null" {
			unassign = true
		} else {
			id, err := strconv.ParseInt(raw, 10, 64)
			if err != nil {
				_ = c.Error(errs.ErrBadRequest)
				c.Status(http.StatusBadRequest)
				return
			}
			migrateTo = &id
		}
	}

	err = sc.severitySvc.DeleteWithMigration(ctx, idProject, idSeverity, migrateTo, unassign)
	var appErr *errs.Error
	switch {
	case err == nil:
		c.Status(http.StatusOK)
	case errors.Is(err, pgx.ErrNoRows):
		_ = c.Error(errs.ErrNotFound)
		c.Status(http.StatusNotFound)
	case errs.As(err, &appErr):
		_ = c.Error(appErr)
		c.Status(appErr.HttpStatus())
	default:
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
	}
}
