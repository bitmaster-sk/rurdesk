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
	var filter model.AgentActivityFilter
	var err error
	if filter.Limit, err = queryPageLimit(c); err != nil {
		return filter, err
	}
	if filter.IdUserAgent, err = queryId(c, "idUserAgent"); err != nil {
		return filter, err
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
