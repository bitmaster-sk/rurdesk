package controller

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strconv"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/report"
	"github.com/gin-gonic/gin"
)

// statusClientClosedRequest keeps a request the client gave up out of the error log.
const statusClientClosedRequest = 499

type ReportController struct {
	reports *report.Service
}

func NewReportController(reports *report.Service) *ReportController {
	return &ReportController{reports: reports}
}

func (rc *ReportController) Catalog(c *gin.Context) {
	c.JSON(http.StatusOK, rc.reports.Catalog())
}

func (rc *ReportController) Query(c *gin.Context) {
	rc.respond(c, http.StatusOK, true, func(ctx context.Context, idUser int64, body []byte) (any, error) {
		return rc.reports.Query(ctx, idUser, body)
	})
}

func (rc *ReportController) GetFilterOptions(c *gin.Context) {
	rc.respond(c, http.StatusOK, true, func(ctx context.Context, idUser int64, body []byte) (any, error) {
		return rc.reports.LoadFilterOptions(ctx, idUser, body)
	})
}

func (rc *ReportController) Validate(c *gin.Context) {
	rc.respond(c, http.StatusNoContent, true, func(_ context.Context, _ int64, body []byte) (any, error) {
		return nil, rc.reports.Validate(body)
	})
}

func (rc *ReportController) GetReports(c *gin.Context) {
	idProject, err := strconv.ParseInt(c.Query("idProject"), 10, 64)
	if err != nil {
		failReport(c, errs.ErrBadRequest)
		return
	}
	rc.respond(c, http.StatusOK, false, func(ctx context.Context, idUser int64, _ []byte) (any, error) {
		return rc.reports.LoadReports(ctx, idUser, idProject)
	})
}

func (rc *ReportController) CreateReport(c *gin.Context) {
	rc.respond(c, http.StatusCreated, true, func(ctx context.Context, idUser int64, body []byte) (any, error) {
		return rc.reports.CreateReport(ctx, idUser, body)
	})
}

func (rc *ReportController) GetReport(c *gin.Context) {
	idReport, isId := reportId(c)
	if !isId {
		return
	}
	rc.respond(c, http.StatusOK, false, func(ctx context.Context, idUser int64, _ []byte) (any, error) {
		return rc.reports.LoadReport(ctx, idUser, idReport)
	})
}

func (rc *ReportController) EditReport(c *gin.Context) {
	idReport, isId := reportId(c)
	if !isId {
		return
	}
	rc.respond(c, http.StatusOK, true, func(ctx context.Context, idUser int64, body []byte) (any, error) {
		return rc.reports.UpdateReport(ctx, idUser, idReport, body)
	})
}

func (rc *ReportController) DeleteReport(c *gin.Context) {
	idReport, isId := reportId(c)
	if !isId {
		return
	}
	rc.respond(c, http.StatusNoContent, false, func(ctx context.Context, idUser int64, _ []byte) (any, error) {
		return nil, rc.reports.DeleteReport(ctx, idUser, idReport)
	})
}

// reportId writes the response itself when the path holds no id.
func reportId(c *gin.Context) (int64, bool) {
	idReport, err := strconv.ParseInt(c.Param("idReport"), 10, 64)
	if err != nil {
		failReport(c, errs.ErrBadRequest)
		return 0, false
	}
	return idReport, true
}

// respond runs the action for the current user and writes its result, or its error.
func (rc *ReportController) respond(c *gin.Context, status int, hasBody bool, action func(ctx context.Context, idUser int64, body []byte) (any, error)) {
	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)
	var body []byte
	if hasBody {
		var err error
		body, err = io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, constants.ReportMaxBodyBytes))
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			failReport(c, errs.ErrReportTooLarge)
			return
		}
		if err != nil {
			failReport(c, errs.ErrBadRequest)
			return
		}
	}
	res, err := action(ctx, user.IdUser, body)
	if ctx.Err() != nil {
		c.Status(statusClientClosedRequest)
		return
	}
	if err != nil {
		failReport(c, err)
		return
	}
	if status == http.StatusNoContent {
		c.Status(status)
		return
	}
	c.JSON(status, res)
}

func failReport(c *gin.Context, err error) {
	status := http.StatusInternalServerError
	var appErr *errs.Error
	if errs.As(err, &appErr) {
		status = appErr.HttpStatus()
	}
	_ = c.Error(err)
	c.Status(status)
}
