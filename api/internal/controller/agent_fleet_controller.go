package controller

import (
	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/gin-gonic/gin"
)

type AgentFleetController struct {
	fleet         *agent.FleetReader
	fleetNotifier *agent.FleetNotifier
	acl           *service.AclService
}

func NewAgentFleetController(fleet *agent.FleetReader, fleetNotifier *agent.FleetNotifier, acl *service.AclService) *AgentFleetController {
	return &AgentFleetController{fleet: fleet, fleetNotifier: fleetNotifier, acl: acl}
}

func (ctrl *AgentFleetController) Get(c *gin.Context) {
	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)
	idsProject, err := ctrl.acl.LoadVisibleProjectIds(ctx, user.IdUser)
	if err != nil {
		ResponseErr(c, err)
		return
	}
	fleet, err := ctrl.fleet.Load(ctx, model.RunViewer{IdUser: user.IdUser, IdsProject: idsProject})
	if err != nil {
		ResponseErr(c, err)
		return
	}
	// The response may be older than the last notice, the next one then has to bring everything.
	ctrl.fleetNotifier.Forget(user.IdUser)
	ResponseOk(c, fleet)
}
