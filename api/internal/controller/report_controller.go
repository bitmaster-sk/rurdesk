package controller

import (
	"errors"
	"io"
	"net/http"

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
	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, constants.ReportMaxBodyBytes))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			err = errs.ErrReportTooLarge
		} else {
			err = errs.ErrBadRequest
		}
		failReport(c, err)
		return
	}
	res, err := rc.reports.Query(ctx, user.IdUser, body)
	if ctx.Err() != nil {
		c.Status(statusClientClosedRequest)
		return
	}
	if err != nil {
		failReport(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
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
