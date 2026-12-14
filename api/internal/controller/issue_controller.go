package controller

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/bitmaster-sk/rurdesk/api/internal/pointer"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/bitmaster-sk/rurdesk/api/internal/urlutil"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/rs/zerolog/log"
)

type IssueController struct {
	issueRepo           *repository.IssueRepository
	projectRepo         *repository.ProjectRepository
	userRepo            *repository.UserRepository
	stateRepo           *repository.StateRepository
	severityRepo        *repository.SeverityRepository
	issueTypeRepo       *repository.IssueTypeRepository
	gitIntRepo          *repository.GitIntegrationRepository
	agentRunRepo        *repository.AgentRunRepository
	agentTaskRepo       *repository.AgentTaskRepository
	agentGwRepo         *repository.AgentGatewayRepository
	projectSkillService *service.ProjectSkillService
	participantRepo     *repository.IssueParticipantRepository
	dispatcher          *agent.Dispatcher
	notifier            notify.INotifier
	acl                 *service.AclService
	tagSvc              *service.TagService
	stagePlan           *service.AgentStagePlanService
	agentTaskConfig     *service.AgentTaskConfigService
	notifSvc            *service.NotificationService
	customFieldValueSvc *service.CustomFieldValueService
	wikiSvc             *service.WikiService
	attachmentLinkSvc   *service.AttachmentLinkService
	hierarchy           *service.HierarchyRollupService
	historySvc          *service.IssueHistoryService
	pool                *pgxpool.Pool
}

func NewIssueController(
	ir *repository.IssueRepository,
	pr *repository.ProjectRepository,
	ur *repository.UserRepository,
	stateRepo *repository.StateRepository,
	severityRepo *repository.SeverityRepository,
	issueTypeRepo *repository.IssueTypeRepository,
	participantRepo *repository.IssueParticipantRepository,
	acl *service.AclService,
	tagSvc *service.TagService,
	notifSvc *service.NotificationService,
	customFieldValueSvc *service.CustomFieldValueService,
	hierarchy *service.HierarchyRollupService,
	historySvc *service.IssueHistoryService,
	pool *pgxpool.Pool,
) *IssueController {
	return &IssueController{
		issueRepo:           ir,
		projectRepo:         pr,
		userRepo:            ur,
		stateRepo:           stateRepo,
		severityRepo:        severityRepo,
		issueTypeRepo:       issueTypeRepo,
		participantRepo:     participantRepo,
		acl:                 acl,
		tagSvc:              tagSvc,
		notifSvc:            notifSvc,
		customFieldValueSvc: customFieldValueSvc,
		hierarchy:           hierarchy,
		historySvc:          historySvc,
		pool:                pool,
	}
}

func (ic *IssueController) WithWiki(wikiSvc *service.WikiService) *IssueController {
	ic.wikiSvc = wikiSvc
	return ic
}

func (ic *IssueController) WithAttachments(attachmentLinkSvc *service.AttachmentLinkService) *IssueController {
	ic.attachmentLinkSvc = attachmentLinkSvc
	return ic
}

func (ic *IssueController) WithGitIntRepo(repo *repository.GitIntegrationRepository) *IssueController {
	ic.gitIntRepo = repo
	return ic
}

func (ic *IssueController) WithAgentRun(
	agentRunRepo *repository.AgentRunRepository,
	agentTaskRepo *repository.AgentTaskRepository,
	agentGwRepo *repository.AgentGatewayRepository,
	projectSkillService *service.ProjectSkillService,
	stagePlan *service.AgentStagePlanService,
	agentTaskConfig *service.AgentTaskConfigService,
	dispatcher *agent.Dispatcher,
	notifier notify.INotifier,
) *IssueController {
	ic.agentRunRepo = agentRunRepo
	ic.agentTaskRepo = agentTaskRepo
	ic.agentGwRepo = agentGwRepo
	ic.projectSkillService = projectSkillService
	ic.stagePlan = stagePlan
	ic.agentTaskConfig = agentTaskConfig
	ic.dispatcher = dispatcher
	ic.notifier = notifier
	return ic
}

func (ic *IssueController) GetIssues(c *gin.Context) {
	idProject, err := strconv.ParseInt(c.Param("idProject"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}

	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)

	if !ic.acl.CanReadProject(ctx, user.IdUser, idProject) {
		_ = c.Error(errs.ErrForbidden)
		c.Status(http.StatusForbidden)
		return
	}

	filter, err := buildIssueFilter(c, idProject)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusUnprocessableEntity)
		return
	}

	if groupBy := c.Query("groupBy"); groupBy != "" {
		ic.getIssuesGrouped(c, filter, groupBy)
		return
	}

	// No limit param → unlimited (back-compat).
	if filter.Limit == nil {
		issues, err := ic.issueRepo.LoadIssues(ctx, filter)
		if err != nil {
			_ = c.Error(err)
			c.Status(http.StatusInternalServerError)
			return
		}
		c.JSON(http.StatusOK, model.IssuesPageRes{Items: issues, NextCursor: nil, Total: len(issues)})
		return
	}

	limit := int(*filter.Limit)
	items, next, err := ic.issueRepo.LoadIssuesPage(ctx, filter, limit)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}
	total, err := ic.issueRepo.CountIssues(ctx, filter)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, model.IssuesPageRes{Items: items, NextCursor: next, Total: total})
}

func (ic *IssueController) getIssuesGrouped(c *gin.Context, filter *model.LoadIssuesFilter, groupBy string) {
	keys := strings.Split(groupBy, ",")
	perGroup := 20
	if filter.Limit != nil {
		perGroup = int(*filter.Limit)
	}
	groups, err := ic.issueRepo.LoadIssuesGrouped(c.Request.Context(), filter, keys, perGroup)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	c.JSON(http.StatusOK, gin.H{"groups": groups})
}

func (ic *IssueController) GetIssue(c *gin.Context) {
	idProject, err := strconv.ParseInt(c.Param("idProject"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	idIssuePublic, err := strconv.ParseInt(c.Param("idIssuePublic"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}

	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)

	if !ic.acl.CanReadProject(ctx, user.IdUser, idProject) {
		_ = c.Error(errs.ErrForbidden)
		c.Status(http.StatusForbidden)
		return
	}

	issue, err := ic.issueRepo.LoadIssue(ctx, &repository.LoadIssueFilter{IdProject: &idProject, IdIssuePublic: &idIssuePublic})
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, issue)
}

func (ic *IssueController) validateIssueRefsInProject(ctx context.Context, idProject int64, idState, idSeverity, idIssueType *int64) error {
	if idState != nil {
		if _, err := ic.stateRepo.LoadState(ctx, idProject, *idState); err != nil {
			return errs.ErrStateNotInProject
		}
	}
	if idSeverity != nil {
		if _, err := ic.severityRepo.LoadSeverity(ctx, idProject, *idSeverity); err != nil {
			return errs.ErrSeverityNotInProject
		}
	}
	if idIssueType != nil {
		if _, err := ic.issueTypeRepo.LoadIssueType(ctx, idProject, *idIssueType); err != nil {
			return errs.ErrIssueTypeNotInProject
		}
	}
	return nil
}

// applyProjectDefaults fills a create request's missing state, severity and
// issue type from the project's configured defaults, so an issue created
// without them (e.g. by an MCP or agent client) still lands on the board —
// the kanban skips tiles with idState == null, so a stateless issue created
// in a project that has a default state would never be visible. Explicit
// values are left untouched; a project without a default keeps the field
// NULL, as before.
func (ic *IssueController) applyProjectDefaults(ctx context.Context, dto *model.CreateIssueReq) error {
	project, err := ic.projectRepo.LoadProject(ctx, dto.IdProject)
	if err != nil {
		return err
	}
	if dto.IdState == nil {
		dto.IdState = project.IdStateDefault
	}
	if dto.IdSeverity == nil {
		dto.IdSeverity = project.IdSeverityDefault
	}
	if dto.IdIssueType == nil {
		dto.IdIssueType = project.IdIssueTypeDefault
	}
	return nil
}

func (ic *IssueController) CreateIssue(c *gin.Context) {
	idProject, err := strconv.ParseInt(c.Param("idProject"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}

	var dto model.CreateIssueReq
	if err := c.ShouldBindJSON(&dto); err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	dto.IdProject = idProject

	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)

	idempotencyKey := c.GetHeader("Idempotency-Key")
	if idempotencyKey != "" {
		if len(idempotencyKey) > 80 {
			_ = c.Error(fmt.Errorf("idempotency key too long"))
			c.Status(http.StatusBadRequest)
			return
		}
		existing, lookupErr := ic.issueRepo.FindByIdempotencyKey(ctx, user.IdUser, idempotencyKey)
		if lookupErr != nil {
			_ = c.Error(lookupErr)
			c.Status(http.StatusInternalServerError)
			return
		}
		if existing != nil {
			c.JSON(http.StatusOK, existing)
			return
		}
		dto.IdempotencyKey = &idempotencyKey
	}

	var result *model.Issue
	err = extctx.RunInTx(ctx, ic.pool, func(ctx context.Context) error {
		if !ic.acl.CanCreateIssue(ctx, user.IdUser, dto.IdProject) {
			return errs.ErrForbidden
		}
		if dto.AssignedTo != nil {
			if !ic.acl.CanReadProject(ctx, *dto.AssignedTo, dto.IdProject) {
				return errs.ErrForbidden
			}
			if err := ic.rejectDisabledAssignee(ctx, *dto.AssignedTo); err != nil {
				return err
			}
		}
		if err := ic.applyProjectDefaults(ctx, &dto); err != nil {
			return err
		}
		if err := ic.validateIssueRefsInProject(ctx, dto.IdProject, dto.IdState, dto.IdSeverity, dto.IdIssueType); err != nil {
			return err
		}
		idsTag, err := ic.tagSvc.ValidateInProject(ctx, dto.IdProject, dto.IdsTag)
		if err != nil {
			return err
		}
		var insertErr error
		result, insertErr = ic.issueRepo.InsertIssue(ctx, &model.Issue{
			IdProject:      dto.IdProject,
			IdState:        dto.IdState,
			IdSeverity:     dto.IdSeverity,
			IdIssueType:    dto.IdIssueType,
			Title:          dto.Title,
			Description:    dto.Description,
			CreateBy:       user.IdUser,
			UpdateBy:       user.IdUser,
			AssignedTo:     dto.AssignedTo,
			Estimated:      dto.Estimated,
			Points:         dto.Points,
			ScheduledAt:    dto.ScheduledAt,
			IdempotencyKey: dto.IdempotencyKey,
		})
		if insertErr != nil {
			return insertErr
		}
		if err := ic.issueRepo.SetIssueTags(ctx, result.IdIssue, idsTag); err != nil {
			return err
		}
		result.IdsTag = idsTag
		idCreator := user.IdUser
		if err := ic.participantRepo.Add(ctx, result.IdIssue, idCreator, "creator", &idCreator); err != nil {
			return fmt.Errorf("adding creator participant: %w", err)
		}
		if dto.AssignedTo != nil && *dto.AssignedTo != idCreator {
			if err := ic.participantRepo.Add(ctx, result.IdIssue, *dto.AssignedTo, "assignee", &idCreator); err != nil {
				return fmt.Errorf("adding assignee participant: %w", err)
			}
		}
		if err := ic.customFieldValueSvc.Apply(ctx, dto.IdProject, result.IdIssue, dto.CustomFields, true); err != nil {
			return err
		}
		if err := ic.syncWikiLinks(ctx, result); err != nil {
			return err
		}
		return ic.linkAttachments(ctx, result, "")
	})
	if err == errs.ErrForbidden {
		_ = c.Error(errs.ErrForbidden)
		c.Status(http.StatusForbidden)
		return
	}
	if err == errs.ErrStateNotInProject || err == errs.ErrSeverityNotInProject || err == errs.ErrIssueTypeNotInProject || err == errs.ErrTagNotInProject {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	var appErr *errs.Error
	if err != nil && errs.As(err, &appErr) {
		_ = c.Error(appErr)
		c.Status(appErr.HttpStatus())
		return
	}
	if err != nil {
		// Race: a concurrent request with the same idempotency key won —
		// Postgres unique_violation (23505); re-select and return the winner.
		var pgErr *pgconn.PgError
		if idempotencyKey != "" && errors.As(err, &pgErr) && pgErr.Code == "23505" {
			existing, lookupErr := ic.issueRepo.FindByIdempotencyKey(ctx, user.IdUser, idempotencyKey)
			if lookupErr == nil && existing != nil {
				c.JSON(http.StatusOK, existing)
				return
			}
		}
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}

	// No prior assignee, so handleAgentAssignment takes its first-assignment path
	// when the new issue is agent-assigned.
	if ic.dispatcher != nil && result != nil {
		ic.handleAgentAssignment(ctx, &model.Issue{}, result)
	}

	// Broadcast so other project members' open views pick it up live.
	if result != nil {
		agent.BroadcastIssueNotice(ctx, ic.notifier, ic.issueRepo, ic.projectRepo, result.IdIssue, notify.ActionCreate)
	}

	c.JSON(http.StatusOK, result)
}

func (ic *IssueController) rejectDisabledAssignee(ctx context.Context, idUser int64) error {
	active, err := ic.userRepo.IsActiveUser(ctx, idUser)
	if err != nil {
		return err
	}
	if !active {
		return errs.ErrUserDisabled
	}
	return nil
}

func (ic *IssueController) EditIssue(c *gin.Context) {
	idProject, err := strconv.ParseInt(c.Param("idProject"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	idIssuePublic, err := strconv.ParseInt(c.Param("idIssuePublic"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}

	var dto model.EditIssueReq
	if err := c.ShouldBindJSON(&dto); err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	if err := dto.Validate(); err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	dto.IdProject = idProject
	dto.IdIssuePublic = idIssuePublic

	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)

	var result *model.Issue
	var oldIssue *model.Issue
	var recomputed []int64
	err = extctx.RunInTx(ctx, ic.pool, func(ctx context.Context) error {
		recomputed = nil
		if !ic.acl.CanUpdateIssue(ctx, user.IdUser, dto.IdProject) {
			return errs.ErrForbidden
		}
		if err := ic.validateIssueRefsInProject(ctx, dto.IdProject, dto.IdState.Value, dto.IdSeverity.Value, dto.IdIssueType.Value); err != nil {
			return err
		}
		var idsTag []int64
		if dto.IdsTag.IsDefined {
			var tagErr error
			idsTag, tagErr = ic.tagSvc.ValidateInProject(ctx, dto.IdProject, dto.IdsTag.OrElse(nil))
			if tagErr != nil {
				return tagErr
			}
		}
		issue, err := ic.issueRepo.LoadIssue(ctx, &repository.LoadIssueFilter{IdProject: &dto.IdProject, IdIssuePublic: &dto.IdIssuePublic})
		if err != nil {
			return err
		}
		snapshot := *issue
		oldIssue = &snapshot
		if issue.IsSummary && issue.ChangesSchedule(dto.ScheduledAt, dto.Estimated) {
			return errs.ErrSummaryComputed
		}

		isAssigneeChanged := dto.AssignedTo.Value != nil && !pointer.Equal(issue.AssignedTo, dto.AssignedTo.Value)
		if isAssigneeChanged && !ic.acl.CanReadProject(ctx, *dto.AssignedTo.Value, dto.IdProject) {
			return errs.ErrForbidden
		}

		idGitIntegration := dto.IdGitIntegration.PtrOrElse(issue.IdGitIntegration)
		mrId := dto.MrId.PtrOrElse(issue.MrId)

		// Both-or-neither: MR link fields must move together.
		if (idGitIntegration == nil) != (mrId == nil) {
			return errs.ErrInvalidMrLink
		}
		if dto.IdGitIntegration.IsDefined && dto.IdGitIntegration.Value != nil && ic.gitIntRepo != nil {
			gi, loadErr := ic.gitIntRepo.LoadByID(ctx, *dto.IdGitIntegration.Value, dto.IdProject)
			if loadErr != nil {
				return loadErr
			}
			if gi == nil {
				return errs.ErrGitIntegrationNotFound
			}
		}

		if dto.AssignedTo.Value != nil && !pointer.Equal(issue.AssignedTo, dto.AssignedTo.Value) {
			if err := ic.rejectDisabledAssignee(ctx, *dto.AssignedTo.Value); err != nil {
				return err
			}
		}

		// An agent with no configured gateway can't be assigned.
		if ic.agentGwRepo != nil && isAssigneeChanged {
			assignee, loadErr := ic.userRepo.LoadUser(ctx, *dto.AssignedTo.Value)
			if loadErr == nil && assignee.IsAgent {
				gw, gwErr := ic.agentGwRepo.LoadByAgentUser(ctx, assignee.IdUser)
				if gwErr != nil || gw == nil {
					return errs.ErrAgentNoGateway
				}
			}
		}

		issue.UpdateBy = user.IdUser
		issue.IdState = dto.IdState.PtrOrElse(issue.IdState)
		issue.IdSeverity = dto.IdSeverity.PtrOrElse(issue.IdSeverity)
		issue.IdIssueType = dto.IdIssueType.PtrOrElse(issue.IdIssueType)
		issue.Title = dto.Title.OrElse(issue.Title)
		issue.Description = dto.Description.OrElse(issue.Description)
		issue.AssignedTo = dto.AssignedTo.PtrOrElse(issue.AssignedTo)
		issue.Estimated = dto.Estimated.OrElse(issue.Estimated)
		issue.Points = dto.Points.PtrOrElse(issue.Points)
		issue.ScheduledAt = dto.ScheduledAt.PtrOrElse(issue.ScheduledAt)
		issue.IdGitIntegration = idGitIntegration
		issue.MrId = mrId

		result, err = ic.issueRepo.UpdateIssue(ctx, issue)
		if err != nil {
			return err
		}
		if dto.IdsTag.IsDefined {
			if err := ic.issueRepo.SetIssueTags(ctx, issue.IdIssue, idsTag); err != nil {
				return err
			}
			result.IdsTag = idsTag
		}
		if err := ic.historySvc.RecordUserEdit(ctx, user.IdUser, &snapshot, issue); err != nil {
			return err
		}
		if dto.AssignedTo.Value != nil {
			if addErr := ic.participantRepo.Add(ctx, issue.IdIssue, *dto.AssignedTo.Value, "assignee", &user.IdUser); addErr != nil {
				return fmt.Errorf("auto-adding assignee as participant (edit): %w", addErr)
			}
		}
		if err := ic.customFieldValueSvc.Apply(ctx, dto.IdProject, issue.IdIssue, dto.CustomFields, false); err != nil {
			return err
		}
		if err := ic.syncWikiLinks(ctx, issue); err != nil {
			return err
		}
		if snapshot.RollupInputsDiffer(issue) {
			var rollupErr error
			recomputed, rollupErr = ic.hierarchy.RecomputeAncestors(ctx, []int64{issue.IdIssue})
			if rollupErr != nil {
				return rollupErr
			}
		}
		if issue.Description == snapshot.Description {
			return nil
		}
		return ic.linkAttachments(ctx, issue, snapshot.Description)
	})
	if err == errs.ErrForbidden {
		_ = c.Error(errs.ErrForbidden)
		c.Status(http.StatusForbidden)
		return
	}
	if err == errs.ErrInvalidMrLink {
		_ = c.Error(errs.ErrInvalidMrLink)
		c.Status(http.StatusBadRequest)
		return
	}
	if err == errs.ErrStateNotInProject || err == errs.ErrSeverityNotInProject || err == errs.ErrIssueTypeNotInProject || err == errs.ErrTagNotInProject {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	if err == errs.ErrGitIntegrationNotFound {
		_ = c.Error(errs.ErrGitIntegrationNotFound)
		c.Status(http.StatusNotFound)
		return
	}
	if err == errs.ErrAgentNoGateway {
		_ = c.Error(errs.ErrAgentNoGateway)
		c.Status(http.StatusUnprocessableEntity)
		return
	}
	if err == errs.ErrUserDisabled {
		_ = c.Error(errs.ErrUserDisabled)
		c.Status(http.StatusUnprocessableEntity)
		return
	}
	var editAppErr *errs.Error
	if err != nil && errs.As(err, &editAppErr) {
		_ = c.Error(editAppErr)
		c.Status(editAppErr.HttpStatus())
		return
	}
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}

	// Notifications, agent dispatch, and broadcasts run outside the transaction.
	if oldIssue != nil {
		project, projErr := ic.projectRepo.LoadProject(ctx, dto.IdProject)
		if projErr == nil {
			ic.sendIssueNotifications(ctx, user, oldIssue, result, project)
		}
	}

	if ic.dispatcher != nil && oldIssue != nil {
		ic.handleAgentAssignment(ctx, oldIssue, result)
	}

	// An assignee change may have added a participant inside the tx above;
	// broadcast the updated list so open clients refresh without a reload.
	if dto.AssignedTo.Value != nil {
		broadcastParticipants(ctx, ic.notifier, ic.projectRepo, ic.participantRepo, dto.IdProject, result.IdIssue)
	}

	agent.BroadcastIssueUpdate(ctx, ic.notifier, ic.issueRepo, ic.projectRepo, result.IdIssue)
	agent.BroadcastIssueNotices(ctx, ic.notifier, ic.issueRepo, ic.projectRepo, recomputed, notify.ActionUpdate)

	c.JSON(http.StatusOK, result)
}

// Creates the run directly rather than through EditIssue, whose assignee hook
// would create a second run carrying the project defaults.
func (ic *IssueController) AssignAgent(c *gin.Context) {
	idProject, err := strconv.ParseInt(c.Param("idProject"), 10, 64)
	if err != nil {
		ResponseErr(c, errs.ErrValidation.WithMessage(err.Error()))
		return
	}
	idIssuePublic, err := strconv.ParseInt(c.Param("idIssuePublic"), 10, 64)
	if err != nil {
		ResponseErr(c, errs.ErrValidation.WithMessage(err.Error()))
		return
	}

	var dto model.CreateAgentRunReq
	if err := c.ShouldBindJSON(&dto); err != nil {
		ResponseErr(c, errs.ErrValidation.WithMessage(err.Error()))
		return
	}

	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)
	if !ic.acl.CanUpdateIssue(ctx, user.IdUser, idProject) {
		ResponseErr(c, errs.ErrForbidden)
		return
	}

	issue, err := ic.issueRepo.LoadIssue(ctx, &repository.LoadIssueFilter{IdProject: &idProject, IdIssuePublic: &idIssuePublic})
	if err != nil {
		ResponseErr(c, err)
		return
	}

	agentUser, err := ic.userRepo.LoadUser(ctx, dto.IdUserAgent)
	if err != nil || agentUser == nil {
		ResponseErr(c, errs.ErrNotFound)
		return
	}
	if !agentUser.IsAgent {
		ResponseErr(c, errs.ErrValidation.WithMessage("the user is not an agent"))
		return
	}
	if !agentUser.IsActive {
		ResponseErr(c, errs.ErrUserDisabled)
		return
	}
	// Same gate as the EditIssue assignee path: without it this endpoint could
	// hand a project's issue to an agent that cannot even read the project.
	if !ic.acl.CanReadProject(ctx, agentUser.IdUser, idProject) {
		ResponseErr(c, errs.ErrForbidden)
		return
	}
	gateway, gwErr := ic.agentGwRepo.LoadByAgentUser(ctx, agentUser.IdUser)
	if gwErr != nil || gateway == nil {
		ResponseErr(c, errs.ErrAgentNoGateway)
		return
	}
	if err := ic.agentTaskConfig.ValidateChoices(gateway, dto.RunChoices); err != nil {
		ResponseErr(c, err)
		return
	}

	existing, err := ic.agentRunRepo.LoadActiveByIssue(ctx, issue.IdIssue)
	if err != nil {
		ResponseErr(c, err)
		return
	}
	if existing != nil && !agent.IsParked(existing, issue.AssignedTo) {
		ResponseErr(c, errs.ErrIssueHasActiveRun)
		return
	}

	oldIssue := *issue

	// The assignee write and the run write must commit together: a refused
	// workflow change or the 23505 race must not leave the issue re-pointed.
	var updated *model.Issue
	var run *model.AgentRun
	err = extctx.RunInTx(ctx, ic.pool, func(ctx context.Context) error {
		issue.AssignedTo = &agentUser.IdUser
		issue.UpdateBy = user.IdUser

		var txErr error
		updated, txErr = ic.issueRepo.UpdateIssue(ctx, issue)
		if txErr != nil {
			return txErr
		}
		if txErr = ic.historySvc.RecordUserEdit(ctx, user.IdUser, &oldIssue, updated); txErr != nil {
			return txErr
		}
		if txErr = ic.participantRepo.Add(ctx, issue.IdIssue, agentUser.IdUser, "assignee", &user.IdUser); txErr != nil {
			return fmt.Errorf("auto-adding assignee as participant (assign-agent): %w", txErr)
		}
		if existing != nil {
			run, txErr = ic.stagePlan.ApplyChoices(ctx, existing.IdRun, dto.RunChoices)
			return txErr
		}
		idUser := user.IdUser
		run, txErr = ic.continueLatestRun(ctx, issue.IdIssue, agentUser.IdUser, &idUser, &dto.RunChoices)
		if errors.Is(txErr, repository.ErrPhaseMismatch) {
			return errs.ErrIssueHasActiveRun
		}
		if txErr != nil || run != nil {
			return txErr
		}
		stagePlan, txErr := ic.stagePlan.BuildFromChoices(constants.RunKindIssue, dto.RunChoices)
		if txErr != nil {
			return txErr
		}
		run, txErr = ic.agentRunRepo.InsertForIssue(ctx, issue.IdIssue, agentUser.IdUser, idProject, stagePlan)
		return txErr
	})
	if err != nil {
		// The partial unique index backstops a race with the EditIssue path.
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			ResponseErr(c, errs.ErrIssueHasActiveRun)
			return
		}
		ResponseErr(c, err)
		return
	}

	if existing != nil {
		ic.handleAgentAssignment(ctx, &oldIssue, updated)
		if run, err = ic.agentRunRepo.LoadById(ctx, existing.IdRun); err != nil {
			ResponseErr(c, err)
			return
		}
	}

	if project, projErr := ic.projectRepo.LoadProject(ctx, idProject); projErr == nil {
		ic.sendIssueNotifications(ctx, user, &oldIssue, updated, project)
	}

	agent.BroadcastRunUpdate(ctx, ic.notifier, ic.projectRepo, ic.issueRepo, ic.agentRunRepo, ic.agentTaskRepo, run)
	broadcastParticipants(ctx, ic.notifier, ic.projectRepo, ic.participantRepo, idProject, updated.IdIssue)
	agent.BroadcastIssueUpdate(ctx, ic.notifier, ic.issueRepo, ic.projectRepo, updated.IdIssue)

	ResponseOk(c, run)
}

func (ic *IssueController) handleAgentAssignment(ctx context.Context, oldIssue, newIssue *model.Issue) {
	if pointer.Equal(oldIssue.AssignedTo, newIssue.AssignedTo) {
		return
	}

	// An assignee change never cancels the run — completed stages are kept for
	// resume/hand-off. The scheduler gates on issue.assigned_to ==
	// run.id_user_agent, so a run parks when the issue leaves its agentUser and resumes
	// when it returns (or is re-pointed below). Only Cancel truly cancels a run.
	existing, _ := ic.agentRunRepo.LoadActiveByIssue(ctx, newIssue.IdIssue)

	// Moving away from an agentUser aborts its in-flight stage: the gateway subprocess
	// stops and the half-finished stage is discarded (redone by whoever picks
	// the run up next). Completed stages and the run phase are untouched.
	if oldIssue.AssignedTo != nil && existing != nil {
		oldUser, err := ic.userRepo.LoadUser(ctx, *oldIssue.AssignedTo)
		if err == nil && oldUser.IsAgent {
			idsTask, cancelErr := ic.agentTaskRepo.CancelNonTerminalForRun(ctx, existing.IdRun)
			if cancelErr != nil {
				log.Warn().Err(cancelErr).Int64("idRun", existing.IdRun).Msg("unassigning the agent: cancelling its stage")
			}
			runForAbort := existing // still points at the old agent
			go func() {
				_ = ic.dispatcher.DispatchCancelled(context.Background(), runForAbort, idsTask)
			}()
		}
	}

	// New assignee isn't an agentUser — nothing to route; the gate parks the run.
	if newIssue.AssignedTo == nil {
		if existing != nil {
			agent.BroadcastRunUpdate(ctx, ic.notifier, ic.projectRepo, ic.issueRepo, ic.agentRunRepo, ic.agentTaskRepo, existing)
		}
		return
	}
	newUser, err := ic.userRepo.LoadUser(ctx, *newIssue.AssignedTo)
	if err != nil || !newUser.IsAgent || !newUser.IsActive {
		if existing != nil {
			agent.BroadcastRunUpdate(ctx, ic.notifier, ic.projectRepo, ic.issueRepo, ic.agentRunRepo, ic.agentTaskRepo, existing)
		}
		return
	}
	gateway, err := ic.agentGwRepo.LoadByAgentUser(ctx, newUser.IdUser)
	if err != nil || gateway == nil {
		// Agent has no gateway — can't route; broadcast so the client sees the
		// run parked instead of silently dropping the update.
		if existing != nil {
			agent.BroadcastRunUpdate(ctx, ic.notifier, ic.projectRepo, ic.issueRepo, ic.agentRunRepo, ic.agentTaskRepo, existing)
		}
		return
	}

	// Resume/hand-off: re-point the existing non-terminal run to the new agent,
	// keeping completed stages; the scheduler dispatches the next stage.
	if existing != nil {
		updated := existing
		if existing.IdUserAgent != newUser.IdUser {
			if reassigned, rerr := ic.agentRunRepo.ReassignAgent(ctx, existing.IdRun, newUser.IdUser); rerr == nil && reassigned != nil {
				updated = reassigned
			}
		}
		agent.BroadcastRunUpdate(ctx, ic.notifier, ic.projectRepo, ic.issueRepo, ic.agentRunRepo, ic.agentTaskRepo, updated)
		return
	}

	var continued *model.AgentRun
	idUser := newIssue.UpdateBy
	err = extctx.RunInTx(ctx, ic.pool, func(ctx context.Context) error {
		var txErr error
		continued, txErr = ic.continueLatestRun(ctx, newIssue.IdIssue, newUser.IdUser, &idUser, nil)
		return txErr
	})
	if errors.Is(err, repository.ErrPhaseMismatch) {
		return // a concurrent assignment already continued it
	}
	if err != nil {
		log.Error().Err(err).Int64("idIssue", newIssue.IdIssue).Msg("continuing the issue's latest run — run not continued")
		return
	}
	if continued != nil {
		agent.BroadcastRunUpdate(ctx, ic.notifier, ic.projectRepo, ic.issueRepo, ic.agentRunRepo, ic.agentTaskRepo, continued)
		return
	}

	// A failing matrix read must not block the run: skills are an enhancement.
	idsSkillByStage, skillErr := ic.projectSkillService.LoadDefaultIdsSkillByStage(ctx, newIssue.IdProject)
	if skillErr != nil {
		log.Warn().Err(skillErr).Int64("idProject", newIssue.IdProject).
			Msg("loading project skill defaults — creating run without skills")
		idsSkillByStage = nil
	}
	stagePlan, err := ic.stagePlan.BuildFromChoices(constants.RunKindIssue, model.RunChoices{IdsSkillByStage: idsSkillByStage})
	if err != nil {
		log.Error().Err(err).Int64("idIssue", newIssue.IdIssue).Msg("building stage plan — run not created")
		return
	}
	run, err := ic.agentRunRepo.InsertForIssue(ctx, newIssue.IdIssue, newUser.IdUser, newIssue.IdProject, stagePlan)
	if err != nil {
		return
	}
	agent.BroadcastRunUpdate(ctx, ic.notifier, ic.projectRepo, ic.issueRepo, ic.agentRunRepo, ic.agentTaskRepo, run)
}

// continueLatestRun continues the issue's latest failed or cancelled run with the agent now assigned,
// applying choices to the stages not started yet. Nil when there is nothing to continue.
func (ic *IssueController) continueLatestRun(ctx context.Context, idIssue, idUserAgent int64, idUser *int64, choices *model.RunChoices) (*model.AgentRun, error) {
	latest, err := ic.agentRunRepo.LoadLatestByIssue(ctx, idIssue)
	if err != nil {
		return nil, err
	}
	if latest == nil || !isContinuable(latest) {
		return nil, nil
	}
	locked, err := ic.agentRunRepo.LoadByIdForUpdate(ctx, latest.IdRun)
	if err != nil {
		return nil, err
	}
	if !isContinuable(locked) {
		return nil, repository.ErrPhaseMismatch
	}
	if choices != nil {
		if locked, err = ic.stagePlan.ApplyChoices(ctx, locked.IdRun, *choices); err != nil {
			return nil, err
		}
	}
	continued, _, err := agent.ContinueRun(ctx, ic.agentRunRepo, ic.agentTaskRepo, locked, constants.ActorTypeUser, idUser, "agent assigned")
	if errors.Is(err, errs.ErrNoStageToContinue) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if continued.IdUserAgent == idUserAgent {
		return continued, nil
	}
	// After the transition: ReassignAgent skips terminal runs.
	return ic.agentRunRepo.ReassignAgent(ctx, continued.IdRun, idUserAgent)
}

func isContinuable(run *model.AgentRun) bool {
	return run.Phase == constants.PhaseFailed || run.Phase == constants.PhaseCancelled
}

func (ic *IssueController) DeleteIssue(c *gin.Context) {
	idProject, err := strconv.ParseInt(c.Param("idProject"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	idIssuePublic, err := strconv.ParseInt(c.Param("idIssuePublic"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}

	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)

	// Snapshot before it disappears — the delete notice carries it.
	var deletedIssue *model.Issue
	var recomputed []int64
	err = extctx.RunInTx(ctx, ic.pool, func(ctx context.Context) error {
		recomputed = nil
		if !ic.acl.CanDeleteIssue(ctx, user.IdUser, idProject) {
			return errs.ErrForbidden
		}
		issue, loadErr := ic.issueRepo.LoadIssue(ctx, &repository.LoadIssueFilter{IdProject: &idProject, IdIssuePublic: &idIssuePublic})
		if loadErr == nil {
			deletedIssue = issue
		}
		var parents []int64
		if deletedIssue != nil {
			var parentErr error
			parents, parentErr = ic.hierarchy.ParentIds(ctx, []int64{deletedIssue.IdIssue})
			if parentErr != nil {
				return parentErr
			}
		}
		if err := ic.issueRepo.DeleteIssue(ctx, idProject, idIssuePublic); err != nil {
			return err
		}
		if len(parents) == 0 {
			return nil
		}
		var rollupErr error
		recomputed, rollupErr = ic.hierarchy.RecomputeFrom(ctx, parents)
		return rollupErr
	})
	if err == errs.ErrForbidden {
		_ = c.Error(errs.ErrForbidden)
		c.Status(http.StatusForbidden)
		return
	}
	if err != nil {
		extctx.GetLogger(ctx).Error().Err(err).Msg("delete issue: error")
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}

	agent.BroadcastIssueSnapshot(ctx, ic.notifier, ic.projectRepo, deletedIssue, notify.ActionDelete)
	agent.BroadcastIssueNotices(ctx, ic.notifier, ic.issueRepo, ic.projectRepo, recomputed, notify.ActionUpdate)

	c.Status(http.StatusOK)
}

func (ic *IssueController) BulkEditIssues(c *gin.Context) {
	idProject, err := strconv.ParseInt(c.Param("idProject"), 10, 64)
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}

	var dto model.BulkEditIssuesReq
	if err := c.ShouldBindJSON(&dto); err != nil {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}

	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)

	var results []*model.Issue
	// Issues whose participant list changed (assignee added) — broadcast after commit.
	var participantChangedIssueIds []int64
	// Issues as they were before the update, for post-commit notifications and
	// agent routing (re-specifying the same agent must not spawn a new run).
	oldByPublic := make(map[int64]*model.Issue)
	var recomputed []int64
	err = extctx.RunInTx(ctx, ic.pool, func(ctx context.Context) error {
		participantChangedIssueIds = nil // reset if the tx body re-runs
		recomputed = nil
		clear(oldByPublic)
		if !ic.acl.CanUpdateIssue(ctx, user.IdUser, idProject) {
			return errs.ErrForbidden
		}

		for i, entry := range dto.Issues {
			if err := ic.validateIssueRefsInProject(ctx, idProject, entry.IdState, entry.IdSeverity, entry.IdIssueType); err != nil {
				return err
			}
			addIdsTag, err := ic.tagSvc.ValidateInProject(ctx, idProject, entry.AddIdsTag)
			if err != nil {
				return err
			}
			removeIdsTag, err := ic.tagSvc.ValidateInProject(ctx, idProject, entry.RemoveIdsTag)
			if err != nil {
				return err
			}
			dto.Issues[i].AddIdsTag = addIdsTag
			dto.Issues[i].RemoveIdsTag = removeIdsTag
			if entry.IdUserAssigned.Value != nil {
				if !ic.acl.CanReadProject(ctx, *entry.IdUserAssigned.Value, idProject) {
					return fmt.Errorf("user %d is not a member of project %d", *entry.IdUserAssigned.Value, idProject)
				}
				if err := ic.rejectDisabledAssignee(ctx, *entry.IdUserAssigned.Value); err != nil {
					return err
				}
				isAgent, agentErr := ic.userRepo.IsAgentUser(ctx, *entry.IdUserAssigned.Value)
				if agentErr != nil {
					return fmt.Errorf("checking bulk assignee: %w", agentErr)
				}
				if isAgent {
					return errs.ErrBulkAgentAssignment
				}
			}
		}

		publicIds := make([]int64, 0, len(dto.Issues))
		for _, entry := range dto.Issues {
			publicIds = append(publicIds, entry.IdIssuePublic)
		}
		if err := ic.hierarchy.LockIssuesInOrder(ctx, idProject, publicIds); err != nil {
			return err
		}
		current, loadErr := ic.issueRepo.LoadIssues(ctx, &model.LoadIssuesFilter{
			IdProject:      idProject,
			IdsIssuePublic: publicIds,
		})
		if loadErr != nil {
			return fmt.Errorf("loading issues before bulk edit: %w", loadErr)
		}
		for _, issue := range current {
			oldByPublic[issue.IdIssuePublic] = issue
		}
		for _, entry := range dto.Issues {
			old, ok := oldByPublic[entry.IdIssuePublic]
			if ok && old.IsSummary && old.ChangesSchedule(model.NewOptionalIfSet(entry.ScheduledAt), model.NewOptionalIfSet(entry.Estimated)) {
				return errs.ErrSummaryComputed
			}
		}

		var txErr error
		results, txErr = ic.issueRepo.BulkUpdateIssues(ctx, idProject, dto.Issues, user.IdUser)
		if txErr != nil {
			return txErr
		}
		// Auto-add each newly-assigned user as a participant.
		issueIdByPublic := make(map[int64]int64, len(results))
		for _, updatedIssue := range results {
			issueIdByPublic[updatedIssue.IdIssuePublic] = updatedIssue.IdIssue
		}
		for _, entry := range dto.Issues {
			if entry.IdUserAssigned.Value == nil {
				continue
			}
			idIssue, ok := issueIdByPublic[entry.IdIssuePublic]
			if !ok {
				continue
			}
			if addErr := ic.participantRepo.Add(ctx, idIssue, *entry.IdUserAssigned.Value, "assignee", &user.IdUser); addErr != nil {
				return fmt.Errorf("auto-adding assignee as participant (bulk edit issue=%d): %w", idIssue, addErr)
			}
			participantChangedIssueIds = append(participantChangedIssueIds, idIssue)
		}
		for _, updated := range results {
			if old, ok := oldByPublic[updated.IdIssuePublic]; ok {
				if err := ic.historySvc.RecordUserEdit(ctx, user.IdUser, old, updated); err != nil {
					return err
				}
			}
		}
		var touched []int64
		for _, updated := range results {
			if old, ok := oldByPublic[updated.IdIssuePublic]; ok && old.RollupInputsDiffer(updated) {
				touched = append(touched, updated.IdIssue)
			}
		}
		var rollupErr error
		recomputed, rollupErr = ic.hierarchy.RecomputeAncestors(ctx, touched)
		return rollupErr
	})

	if err == errs.ErrForbidden {
		_ = c.Error(errs.ErrForbidden)
		c.Status(http.StatusForbidden)
		return
	}
	if err == errs.ErrUserDisabled || err == errs.ErrBulkAgentAssignment || err == errs.ErrSummaryComputed {
		_ = c.Error(err)
		c.Status(http.StatusUnprocessableEntity)
		return
	}
	if err == errs.ErrStateNotInProject || err == errs.ErrSeverityNotInProject || err == errs.ErrIssueTypeNotInProject || err == errs.ErrTagNotInProject {
		_ = c.Error(err)
		c.Status(http.StatusBadRequest)
		return
	}
	if err != nil {
		_ = c.Error(err)
		c.Status(http.StatusInternalServerError)
		return
	}

	for _, idIssue := range participantChangedIssueIds {
		broadcastParticipants(ctx, ic.notifier, ic.projectRepo, ic.participantRepo, idProject, idIssue)
	}

	// Broadcast every updated issue — the gantt drag/resize cascade depends on it.
	for _, updatedIssue := range results {
		agent.BroadcastIssueSnapshot(ctx, ic.notifier, ic.projectRepo, updatedIssue, notify.ActionUpdate)
	}
	agent.BroadcastIssueNotices(ctx, ic.notifier, ic.issueRepo, ic.projectRepo, recomputed, notify.ActionUpdate)

	if project, projErr := ic.projectRepo.LoadProject(ctx, idProject); projErr == nil {
		for _, newIssue := range results {
			if oldIssue, ok := oldByPublic[newIssue.IdIssuePublic]; ok {
				ic.sendIssueNotifications(ctx, user, oldIssue, newIssue, project)
			}
		}
	}

	// Reuses single-issue routing with the captured old assignee so an
	// unchanged agent assignment is a no-op rather than a duplicate run.
	if ic.dispatcher != nil {
		for _, newIssue := range results {
			oldIssue, ok := oldByPublic[newIssue.IdIssuePublic]
			if !ok || pointer.Equal(oldIssue.AssignedTo, newIssue.AssignedTo) {
				continue
			}
			ic.handleAgentAssignment(ctx, oldIssue, newIssue)
		}
	}

	c.JSON(http.StatusOK, results)
}

// buildIssueFilter constructs a LoadIssuesFilter from query params. Errors only on
// a malformed *Within — a silently dropped window would widen the result set.
func buildIssueFilter(c *gin.Context, idProject int64) (*model.LoadIssuesFilter, error) {
	f := &model.LoadIssuesFilter{IdProject: idProject}
	f.Title = c.Query("title")
	f.IdsSeverity = urlutil.ParseInt64Array(c, "idsSeverity")
	f.SeverityUnset = c.Query("severityUnset") == "true"
	f.IdsIssueType = urlutil.ParseInt64Array(c, "idsIssueType")
	f.IssueTypeUnset = c.Query("issueTypeUnset") == "true"
	f.IdsState = urlutil.ParseInt64Array(c, "idsState")
	f.StateUnset = c.Query("stateUnset") == "true"
	f.IdsAssignedTo = urlutil.ParseInt64Array(c, "idsAssignedTo")
	f.AssignedToUnset = c.Query("assignedToUnset") == "true"
	f.IdsTag = urlutil.ParseInt64Array(c, "idsTag")
	f.TagUnset = c.Query("tagUnset") == "true"
	f.ScheduledAtUnset = c.Query("scheduledAtUnset") == "true"
	f.AssignedToNull = c.Query("assignedToNull") == "true"
	f.IdsIssuePublic = urlutil.ParseInt64Array(c, "idsIssuePublic")
	if v := c.Query("idSprint"); v != "" {
		if id, err := strconv.ParseInt(v, 10, 64); err == nil {
			f.IdSprint = &id
		}
	}
	f.SprintUnset = c.Query("sprintUnset") == "true"
	f.IncludeCustomFields = c.Query("includeCustomFields") == "true"
	orderCol := c.Query("orderColumn")
	orderDir := c.Query("orderDirection")
	if orderCol != "" {
		f.Order = &model.Order{Column: orderCol, Direction: orderDir}
	}
	if search := c.Query("search"); search != "" {
		f.Search = &search
	}
	if c.Query("excludeFinalStates") == "true" {
		f.ExcludeFinalStates = true
	}
	if limitStr := c.Query("limit"); limitStr != "" {
		if limit, err := strconv.ParseInt(limitStr, 10, 64); err == nil && limit > 0 {
			if limit > 200 {
				limit = 200
			}
			f.Limit = &limit
		}
	}
	if offsetStr := c.Query("offset"); offsetStr != "" {
		if offset, err := strconv.ParseInt(offsetStr, 10, 64); err == nil && offset >= 0 {
			f.Offset = &offset
		}
	}
	if cursor := c.Query("cursor"); cursor != "" {
		f.Cursor = &cursor
	}
	// Date-range filters (calendar/gantt windowing).
	parseTime := func(q string) time.Time {
		if v := c.Query(q); v != "" {
			if t, err := time.Parse(time.RFC3339, v); err == nil {
				return t
			}
		}
		return time.Time{}
	}
	f.ScheduledAtFrom = parseTime("scheduledAtFrom")
	f.ScheduledAtTo = parseTime("scheduledAtTo")
	f.CreateAtFrom = parseTime("createAtFrom")
	f.CreateAtTo = parseTime("createAtTo")
	f.UpdateAtFrom = parseTime("updateAtFrom")
	f.UpdateAtTo = parseTime("updateAtTo")

	var err error
	if f.CreateAtWithin, err = parseWithinParam(c, "createAtWithin"); err != nil {
		return nil, err
	}
	if f.UpdateAtWithin, err = parseWithinParam(c, "updateAtWithin"); err != nil {
		return nil, err
	}
	return f, nil
}

func parseWithinParam(c *gin.Context, key string) (time.Duration, error) {
	raw := c.Query(key)
	if raw == "" {
		return 0, nil
	}
	within, err := urlutil.ParsePositiveDuration(raw)
	if err != nil {
		return 0, errs.ErrInvalidWithin
	}
	return within, nil
}

func (ic *IssueController) sendIssueNotifications(
	ctx context.Context,
	actor model.User,
	oldIssue *model.Issue,
	newIssue *model.Issue,
	project *model.Project,
) {
	idProject := project.IdProject
	idIssuePublic := newIssue.IdIssuePublic

	source := ""
	if isAgent, err := ic.userRepo.IsAgentUser(ctx, actor.IdUser); err == nil && isAgent {
		source = "agent"
	}

	base := &model.CreateNotificationReq{
		IdProject:           &idProject,
		ProjectName:         project.Name,
		ProjectColor:        project.Color,
		ActorName:           actor.Name,
		ActorAvatarBg:       actor.ColorAvatarBg,
		ActorAvatarInitials: actor.AvatarInitials,
		RefType:             constants.NotificationRefTypeIssue,
		RefId:               strconv.FormatInt(newIssue.IdIssue, 10),
		RefTitle:            newIssue.Title,
		RefPublicId:         &idIssuePublic,
		Source:              source,
	}

	// Assignee changed
	if !pointer.Equal(oldIssue.AssignedTo, newIssue.AssignedTo) && newIssue.AssignedTo != nil {
		if *newIssue.AssignedTo != actor.IdUser {
			dto := *base
			dto.IdUser = *newIssue.AssignedTo
			dto.Type = constants.NotificationTypeAssigned
			if notifErr := ic.notifSvc.Notify(ctx, &dto); notifErr != nil {
				log.Warn().Err(notifErr).
					Int64("idUser", dto.IdUser).
					Int64("idIssue", newIssue.IdIssue).
					Msg("sendIssueNotifications: failed to create notification")
			}
		}
	}

	// State changed — notify creator and assignee (except actor)
	if !pointer.Equal(oldIssue.IdState, newIssue.IdState) {
		var stateBody *model.NotificationBodyState
		if newIssue.IdState != nil {
			if state, err := ic.stateRepo.LoadState(ctx, newIssue.IdProject, *newIssue.IdState); err == nil {
				stateBody = &model.NotificationBodyState{StateName: state.Name}
			}
		}
		for _, recipientId := range uniqueRecipients(newIssue.CreateBy, newIssue.AssignedTo, actor.IdUser) {
			dto := *base
			dto.IdUser = recipientId
			dto.Type = constants.NotificationTypeStateChanged
			dto.Body = stateBody
			if notifErr := ic.notifSvc.Notify(ctx, &dto); notifErr != nil {
				log.Warn().Err(notifErr).
					Int64("idUser", recipientId).
					Int64("idIssue", newIssue.IdIssue).
					Msg("sendIssueNotifications: failed to create notification")
			}
		}
	}

	// Severity changed — notify creator and assignee (except actor)
	if !pointer.Equal(oldIssue.IdSeverity, newIssue.IdSeverity) {
		var severityBody *model.NotificationBodySeverity
		notificationType := constants.NotificationTypeSeverityEscalated
		if newIssue.IdSeverity != nil {
			if sev, err := ic.severityRepo.LoadSeverity(ctx, newIssue.IdProject, *newIssue.IdSeverity); err == nil {
				severityBody = &model.NotificationBodySeverity{SeverityName: sev.Title, SeverityColor: sev.Color}
				if oldIssue.IdSeverity != nil {
					if oldSev, err := ic.severityRepo.LoadSeverity(ctx, oldIssue.IdProject, *oldIssue.IdSeverity); err == nil {
						if sev.OrderRank < oldSev.OrderRank {
							notificationType = constants.NotificationTypeSeverityDeescalated
						}
					}
				}
			}
		} else {
			notificationType = constants.NotificationTypeSeverityDeescalated
		}

		for _, recipientId := range uniqueRecipients(newIssue.CreateBy, newIssue.AssignedTo, actor.IdUser) {
			dto := *base
			dto.IdUser = recipientId
			dto.Type = notificationType
			dto.Body = severityBody
			if notifErr := ic.notifSvc.Notify(ctx, &dto); notifErr != nil {
				log.Warn().Err(notifErr).
					Int64("idUser", recipientId).
					Int64("idIssue", newIssue.IdIssue).
					Msg("sendIssueNotifications: failed to create notification")
			}
		}
	}
}

func uniqueRecipients(creatorId int64, assignedTo *int64, excludeId int64) []int64 {
	seen := map[int64]bool{excludeId: true}
	var result []int64
	if !seen[creatorId] {
		seen[creatorId] = true
		result = append(result, creatorId)
	}
	if assignedTo != nil && !seen[*assignedTo] {
		seen[*assignedTo] = true
		result = append(result, *assignedTo)
	}
	return result
}

func (ic *IssueController) syncWikiLinks(ctx context.Context, issue *model.Issue) error {
	if ic.wikiSvc == nil {
		return nil
	}
	return ic.wikiSvc.SyncIssueDescription(ctx, issue.IdIssue, issue.IdProject, issue.Description)
}

func (ic *IssueController) linkAttachments(ctx context.Context, issue *model.Issue, previousDescription string) error {
	if ic.attachmentLinkSvc == nil {
		return nil
	}
	return ic.attachmentLinkSvc.LinkIssueAttachments(ctx, issue, previousDescription)
}
