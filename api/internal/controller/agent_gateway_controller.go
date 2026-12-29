package controller

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"strconv"

	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/gin-gonic/gin"
)

// AgentGatewayController manages the 1:1 agent→gateway record. All endpoints sit
// behind the AdminOnly middleware; handlers only validate the target user.
type AgentGatewayController struct {
	agentGwRepo *repository.AgentGatewayRepository
	userRepo    *repository.UserRepository
	taskConfig  *service.AgentTaskConfigService
}

func NewAgentGatewayController(
	agentGwRepo *repository.AgentGatewayRepository,
	userRepo *repository.UserRepository,
	taskConfig *service.AgentTaskConfigService,
) *AgentGatewayController {
	return &AgentGatewayController{
		agentGwRepo: agentGwRepo,
		userRepo:    userRepo,
		taskConfig:  taskConfig,
	}
}

// requireAgent aborts with 422 unless the target user is an agent.
func (ctrl *AgentGatewayController) requireAgent(c *gin.Context) (int64, bool) {
	idUser, err := strconv.ParseInt(c.Param("idUser"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return 0, false
	}
	isAgent, err := ctrl.userRepo.IsAgentUser(c.Request.Context(), idUser)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return 0, false
	}
	if !isAgent {
		_ = c.Error(errs.ErrNotAnAgent)
		c.Status(http.StatusUnprocessableEntity)
		return 0, false
	}
	return idUser, true
}

func generateWebhookSecret() ([]byte, error) {
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return nil, err
	}
	return secret, nil
}

func (ctrl *AgentGatewayController) GetAgentGateway(c *gin.Context) {
	idUser, ok := ctrl.requireAgent(c)
	if !ok {
		return
	}
	gw, err := ctrl.agentGwRepo.LoadByAgentUser(c.Request.Context(), idUser)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}
	if gw == nil {
		c.JSON(http.StatusOK, nil)
		return
	}
	if err := ctrl.addEfforts(c, gw); err != nil {
		ResponseErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gw)
}

func (ctrl *AgentGatewayController) addEfforts(c *gin.Context, gw *model.AgentGateway) error {
	efforts, err := ctrl.taskConfig.LoadModelEfforts(c.Request.Context(), gw)
	if err != nil {
		return err
	}
	gw.EffortsByModel = efforts.EffortsByModel
	return nil
}

// checkModelOverride refuses a model the gateway does not offer, unless it is the stored one or empty.
func (ctrl *AgentGatewayController) checkModelOverride(c *gin.Context, idUserAgent int64, modelOverride *string) error {
	if modelOverride == nil || *modelOverride == "" {
		return nil
	}
	gw, err := ctrl.agentGwRepo.LoadByAgentUser(c.Request.Context(), idUserAgent)
	if err != nil || gw == nil {
		return err
	}
	isStored := gw.ModelOverride != nil && *gw.ModelOverride == *modelOverride
	if isStored || gw.IsSupportedModel(*modelOverride) {
		return nil
	}
	return errs.ErrAgentModelNotOffered.WithMessage("the agent does not offer the model " + *modelOverride)
}

func (ctrl *AgentGatewayController) CreateAgentGateway(c *gin.Context) {
	idUser, ok := ctrl.requireAgent(c)
	if !ok {
		return
	}

	var req model.CreateAgentGatewayReq
	if err := c.ShouldBindJSON(&req); err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}

	secret, err := generateWebhookSecret()
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}

	gw, err := ctrl.agentGwRepo.Insert(c.Request.Context(), idUser, req, secret)
	if isConflict(err) {
		_ = c.Error(errs.ErrGatewayExists)
		c.Status(http.StatusConflict)
		return
	} else if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}

	if err := ctrl.addEfforts(c, gw); err != nil {
		ResponseErr(c, err)
		return
	}
	c.JSON(http.StatusOK, &model.CreateAgentGatewayRes{
		AgentGateway:          *gw,
		TrackerToGatewayToken: hex.EncodeToString(secret),
	})
}

// UpdateAgentGateway changes the gateway URL of an existing record (admin edit).
// The webhook secret is untouched — no new token is issued.
func (ctrl *AgentGatewayController) UpdateAgentGateway(c *gin.Context) {
	idUser, ok := ctrl.requireAgent(c)
	if !ok {
		return
	}

	var req model.CreateAgentGatewayReq
	if err := c.ShouldBindJSON(&req); err != nil {
		ResponseErr(c, errs.ErrValidation.WithMessage(err.Error()))
		return
	}

	if err := ctrl.checkModelOverride(c, idUser, req.ModelOverride); err != nil {
		ResponseErr(c, err)
		return
	}
	gw, err := ctrl.agentGwRepo.Update(c.Request.Context(), idUser, req)
	if errors.Is(err, repository.ErrAgentGatewayNotFound) {
		ResponseErr(c, errs.ErrNotFound)
		return
	} else if err != nil {
		ResponseErr(c, err)
		return
	}

	if err := ctrl.addEfforts(c, gw); err != nil {
		ResponseErr(c, err)
		return
	}
	ResponseOk(c, gw)
}

// RegenerateGatewayToken replaces the gateway's webhook signing secret and
// returns the new one-time token. The old secret stops verifying immediately.
func (ctrl *AgentGatewayController) RegenerateGatewayToken(c *gin.Context) {
	idUser, ok := ctrl.requireAgent(c)
	if !ok {
		return
	}

	secret, err := generateWebhookSecret()
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}

	gw, err := ctrl.agentGwRepo.UpdateSecret(c.Request.Context(), idUser, secret)
	if errors.Is(err, repository.ErrAgentGatewayNotFound) {
		_ = c.Error(errs.ErrNotFound)
		c.Status(http.StatusNotFound)
		return
	} else if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}

	if err := ctrl.addEfforts(c, gw); err != nil {
		ResponseErr(c, err)
		return
	}
	c.JSON(http.StatusOK, &model.CreateAgentGatewayRes{
		AgentGateway:          *gw,
		TrackerToGatewayToken: hex.EncodeToString(secret),
	})
}

func (ctrl *AgentGatewayController) DeleteAgentGateway(c *gin.Context) {
	idUser, ok := ctrl.requireAgent(c)
	if !ok {
		return
	}
	err := ctrl.agentGwRepo.DeleteByAgentUser(c.Request.Context(), idUser)
	if errors.Is(err, repository.ErrAgentGatewayNotFound) {
		_ = c.Error(errs.ErrNotFound)
		c.Status(http.StatusNotFound)
		return
	} else if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}
	c.Status(http.StatusOK)
}
