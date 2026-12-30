package controller

import (
	"encoding/base64"
	"strconv"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/gin-gonic/gin"
)

const (
	activityLimitDefault = 30
	activityLimitMax     = 100
)

type AgentActivityController struct {
	activity *agent.ActivityReader
	acl      *service.AclService
}

func NewAgentActivityController(activity *agent.ActivityReader, acl *service.AclService) *AgentActivityController {
	return &AgentActivityController{activity: activity, acl: acl}
}

func (ctrl *AgentActivityController) GetAgentActivity(c *gin.Context) {
	ctx := c.Request.Context()
	filter, err := parseActivityFilter(c)
	if err != nil {
		ResponseErr(c, err)
		return
	}
	user, _ := extctx.GetUser(ctx)
	idsProject, err := ctrl.acl.LoadVisibleProjectIds(ctx, user.IdUser)
	if err != nil {
		ResponseErr(c, err)
		return
	}
	items, idEventLast, err := ctrl.activity.LoadActivity(ctx, model.RunViewer{IdUser: user.IdUser, IdsProject: idsProject}, filter)
	if err != nil {
		ResponseErr(c, err)
		return
	}
	page := model.AgentActivityPageRes{Items: items}
	if idEventLast != nil {
		cursor := base64.URLEncoding.EncodeToString([]byte(strconv.FormatInt(*idEventLast, 10)))
		page.NextCursor = &cursor
	}
	ResponseOk(c, page)
}

func parseActivityFilter(c *gin.Context) (model.AgentActivityFilter, error) {
	filter := model.AgentActivityFilter{Limit: activityLimitDefault}
	if value := c.Query("limit"); value != "" {
		limit, err := strconv.Atoi(value)
		if err != nil || limit < 1 || limit > activityLimitMax {
			return filter, errs.ErrBadRequest.WithMessage("limit must be between 1 and 100")
		}
		filter.Limit = limit
	}
	if value := c.Query("idUserAgent"); value != "" {
		idUserAgent, err := strconv.ParseInt(value, 10, 64)
		if err != nil || idUserAgent < 1 {
			return filter, errs.ErrBadRequest.WithMessage("idUserAgent must be a positive number")
		}
		filter.IdUserAgent = &idUserAgent
	}
	if value := c.Query("cursor"); value != "" {
		decoded, _ := base64.URLEncoding.DecodeString(value)
		idEvent, err := strconv.ParseInt(string(decoded), 10, 64)
		if err != nil || idEvent < 1 {
			return filter, errs.ErrBadRequest.WithMessage("invalid cursor")
		}
		filter.IdEventBefore = &idEvent
	}
	return filter, nil
}
