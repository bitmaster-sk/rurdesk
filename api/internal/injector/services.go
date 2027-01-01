package injector

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/ai"
	"github.com/bitmaster-sk/rurdesk/api/internal/authpolicy"
	"github.com/bitmaster-sk/rurdesk/api/internal/controller"
	"github.com/bitmaster-sk/rurdesk/api/internal/deactivation"
	"github.com/bitmaster-sk/rurdesk/api/internal/githost"
	"github.com/bitmaster-sk/rurdesk/api/internal/license"
	"github.com/bitmaster-sk/rurdesk/api/internal/mcp"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/bitmaster-sk/rurdesk/api/internal/publicurl"
	"github.com/bitmaster-sk/rurdesk/api/internal/report"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/bitmaster-sk/rurdesk/api/internal/router"
	"github.com/bitmaster-sk/rurdesk/api/internal/scheduler"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/go-redis/redis/v8"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/rs/zerolog"
	"github.com/spf13/viper"
)

var di = NewDependencyInjector()

func Clear(key string) {
	di.Clear(key)
}

// ClearAll drops every dependency, closing the ones that own OS resources first.
// Tests call it per suite; dropping the map alone leaves the pgx pool and redis
// client connected for the life of the process and exhausts max_connections.
func ClearAll() {
	if pool, err := peek[*pgxpool.Pool]("db"); err == nil {
		pool.Close()
	}
	if cache, err := peek[*redis.Client]("cache"); err == nil {
		_ = cache.Close()
	}
	di.ClearAll()
}

// peek returns an already-constructed dependency without creating one.
func peek[T any](key string) (T, error) {
	var zero T
	instance, ok := di.Peek(key)
	if !ok {
		return zero, fmt.Errorf("dependency %q not constructed", key)
	}
	typed, ok := instance.(T)
	if !ok {
		return zero, fmt.Errorf("dependency %q has unexpected type %T", key, instance)
	}
	return typed, nil
}

// Set injects a dependency by key, for testing only.
func Set(key string, instance any) {
	di.Set(key, instance)
}

func GetHttpServer() *gin.Engine {
	instance, _ := di.GetWithNew("http-server", func() (any, error) {
		server := gin.New()
		server.Use(gin.Recovery())
		return server, nil
	})
	return instance.(*gin.Engine)
}

func GetBaseLogger() zerolog.Logger {
	instance, _ := di.GetWithNew("base-logger", func() (any, error) {
		logger := zerolog.New(os.Stdout).With().Timestamp().Logger()
		return logger, nil
	})
	return instance.(zerolog.Logger)
}

func GetCache() (*redis.Client, error) {
	instance, err := di.GetWithNew("cache", func() (any, error) {
		cache := redis.NewClient(&redis.Options{
			Addr:     fmt.Sprintf("%s:%d", viper.GetString("CACHE_HOST"), viper.GetInt("CACHE_PORT")),
			Password: viper.GetString("CACHE_PASSWORD"),
			DB:       viper.GetInt("CACHE_DB"),
		})
		return cache, nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*redis.Client), nil
}

func GetDb() (*pgxpool.Pool, error) {
	instance, err := di.GetWithNew("db", func() (any, error) {
		dsn := fmt.Sprintf("postgres://%s:%s@%s/%s",
			viper.GetString("DATABASE_USER"),
			viper.GetString("DATABASE_PASSWORD"),
			viper.GetString("DATABASE_HOST"),
			viper.GetString("DATABASE_NAME"),
		)
		return pgxpool.New(context.Background(), dsn)
	})
	if err != nil {
		return nil, err
	}
	return instance.(*pgxpool.Pool), nil
}

// mustDb and mustCache fail the boot loudly. The accessors below run once from
// main's wiring and there is no recovery from "no database"; discarding the
// error instead hands every repository a nil pool, which surfaces as a nil
// dereference on the first request, far from the cause.
func mustDb() *pgxpool.Pool {
	pool, err := GetDb()
	if err != nil {
		panic(fmt.Sprintf("injector: database pool unavailable: %v", err))
	}
	return pool
}

// mustAgentThinkingService mirrors mustDb for the thinking service used by the
// admin controller's run-cancel-on-disable path.
func mustAgentThinkingService() *agent.ThinkingService {
	svc, err := GetAgentThinkingService()
	if err != nil {
		panic(fmt.Sprintf("injector: agent thinking service unavailable: %v", err))
	}
	return svc
}

func mustCache() *redis.Client {
	client, err := GetCache()
	if err != nil {
		panic(fmt.Sprintf("injector: cache client unavailable: %v", err))
	}
	return client
}

func mustPublicBaseUrl() string {
	baseUrl, err := publicurl.Load()
	if err != nil {
		panic(fmt.Sprintf("injector: %v", err))
	}
	return baseUrl
}

func mustAppSettings() *service.AppSettingsService {
	settings, err := GetAppSettingsService()
	if err != nil {
		panic(fmt.Sprintf("injector: app settings unavailable: %v", err))
	}
	return settings
}

func GetAgentTaskConfigService() *service.AgentTaskConfigService {
	instance, _ := di.GetWithNew("agent-dispatch-service", func() (any, error) {
		return service.NewAgentTaskConfigService(mustAppSettings(), GetAgentGatewayRepository(), GetAiModelRepository()), nil
	})
	return instance.(*service.AgentTaskConfigService)
}

func GetNotifier() *notify.Notifier {
	instance, _ := di.GetWithNew("notifier", func() (any, error) {
		return notify.NewNotifier(), nil
	})
	return instance.(*notify.Notifier)
}

func GetUserRepository() *repository.UserRepository {
	instance, _ := di.GetWithNew("user-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewUserRepository(pool), nil
	})
	return instance.(*repository.UserRepository)
}

func GetTeamRepository() *repository.TeamRepository {
	instance, _ := di.GetWithNew("team-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewTeamRepository(pool, GetRunListNotifier()), nil
	})
	return instance.(*repository.TeamRepository)
}

func GetProjectRepository() *repository.ProjectRepository {
	instance, _ := di.GetWithNew("project-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewProjectRepository(pool, GetRunListNotifier()), nil
	})
	return instance.(*repository.ProjectRepository)
}

func GetMessageRepository() *repository.MessageRepository {
	instance, _ := di.GetWithNew("message-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewMessageRepository(pool), nil
	})
	return instance.(*repository.MessageRepository)
}

func GetIssueRepository() *repository.IssueRepository {
	instance, _ := di.GetWithNew("issue-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewIssueRepository(pool, GetRunListNotifier()), nil
	})
	return instance.(*repository.IssueRepository)
}

func GetSeverityRepository() *repository.SeverityRepository {
	instance, _ := di.GetWithNew("severity-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewSeverityRepository(pool), nil
	})
	return instance.(*repository.SeverityRepository)
}

func GetIssueTypeRepository() *repository.IssueTypeRepository {
	instance, _ := di.GetWithNew("issue-type-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewIssueTypeRepository(pool), nil
	})
	return instance.(*repository.IssueTypeRepository)
}

func GetReleaseRepository() *repository.ReleaseRepository {
	instance, _ := di.GetWithNew("release-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewReleaseRepository(pool, GetRunListNotifier()), nil
	})
	return instance.(*repository.ReleaseRepository)
}

func GetTagRepository() *repository.TagRepository {
	instance, _ := di.GetWithNew("tag-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewTagRepository(pool), nil
	})
	return instance.(*repository.TagRepository)
}

func GetCustomFieldRepository() *repository.CustomFieldRepository {
	instance, _ := di.GetWithNew("custom-field-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewCustomFieldRepository(pool), nil
	})
	return instance.(*repository.CustomFieldRepository)
}

func GetWikiSpaceRepository() *repository.WikiSpaceRepository {
	instance, _ := di.GetWithNew("wiki-space-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewWikiSpaceRepository(pool), nil
	})
	return instance.(*repository.WikiSpaceRepository)
}

func GetWikiPageRepository() *repository.WikiPageRepository {
	instance, _ := di.GetWithNew("wiki-page-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewWikiPageRepository(pool), nil
	})
	return instance.(*repository.WikiPageRepository)
}

func GetWikiPageVersionRepository() *repository.WikiPageVersionRepository {
	instance, _ := di.GetWithNew("wiki-page-version-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewWikiPageVersionRepository(pool), nil
	})
	return instance.(*repository.WikiPageVersionRepository)
}

func GetWikiPageDraftRepository() *repository.WikiPageDraftRepository {
	instance, _ := di.GetWithNew("wiki-page-draft-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewWikiPageDraftRepository(pool), nil
	})
	return instance.(*repository.WikiPageDraftRepository)
}

func GetWikiPageLinkRepository() *repository.WikiPageLinkRepository {
	instance, _ := di.GetWithNew("wiki-page-link-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewWikiPageLinkRepository(pool), nil
	})
	return instance.(*repository.WikiPageLinkRepository)
}

func GetWikiIssuePageRepository() *repository.WikiIssuePageRepository {
	instance, _ := di.GetWithNew("wiki-issue-page-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewWikiIssuePageRepository(pool), nil
	})
	return instance.(*repository.WikiIssuePageRepository)
}

func GetAttachmentStorage() repository.AttachmentStorage {
	instance, _ := di.GetWithNew("attachment-storage", func() (any, error) {
		pool := mustDb()
		return repository.NewPostgresAttachmentStorage(pool), nil
	})
	return instance.(repository.AttachmentStorage)
}

func GetAttachmentRepository() *repository.AttachmentRepository {
	instance, _ := di.GetWithNew("attachment-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewAttachmentRepository(pool), nil
	})
	return instance.(*repository.AttachmentRepository)
}

func GetCustomFieldService() *service.CustomFieldService {
	instance, _ := di.GetWithNew("custom-field-service", func() (any, error) {
		pool := mustDb()
		return service.NewCustomFieldService(pool, GetCustomFieldRepository(), GetCustomFieldValueRepository()), nil
	})
	return instance.(*service.CustomFieldService)
}

func GetCustomFieldValueRepository() *repository.CustomFieldValueRepository {
	instance, _ := di.GetWithNew("custom-field-value-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewCustomFieldValueRepository(pool), nil
	})
	return instance.(*repository.CustomFieldValueRepository)
}

func GetCustomFieldValueService() *service.CustomFieldValueService {
	instance, _ := di.GetWithNew("custom-field-value-service", func() (any, error) {
		return service.NewCustomFieldValueService(
			GetCustomFieldRepository(), GetCustomFieldValueRepository()), nil
	})
	return instance.(*service.CustomFieldValueService)
}

func GetStateRepository() *repository.StateRepository {
	instance, _ := di.GetWithNew("state-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewStateRepository(pool, GetRunListNotifier()), nil
	})
	return instance.(*repository.StateRepository)
}

func GetSprintRepository() *repository.SprintRepository {
	instance, _ := di.GetWithNew("sprint-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewSprintRepository(pool), nil
	})
	return instance.(*repository.SprintRepository)
}

func GetSavedViewRepository() *repository.SavedViewRepository {
	instance, _ := di.GetWithNew("saved-view-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewSavedViewRepository(pool), nil
	})
	return instance.(*repository.SavedViewRepository)
}

func GetSprintService() *service.SprintService {
	instance, _ := di.GetWithNew("sprint-service", func() (any, error) {
		pool := mustDb()
		return service.NewSprintService(pool, GetSprintRepository(), GetStateRepository()), nil
	})
	return instance.(*service.SprintService)
}

func GetStateService() *service.StateService {
	instance, _ := di.GetWithNew("state-service", func() (any, error) {
		pool := mustDb()
		return service.NewStateService(pool, GetStateRepository(), GetIssueRepository()), nil
	})
	return instance.(*service.StateService)
}

func GetSeverityService() *service.SeverityService {
	instance, _ := di.GetWithNew("severity-service", func() (any, error) {
		pool := mustDb()
		return service.NewSeverityService(pool, GetSeverityRepository()), nil
	})
	return instance.(*service.SeverityService)
}

func GetProjectMemberService() *service.ProjectMemberService {
	instance, _ := di.GetWithNew("project-member-service", func() (any, error) {
		return service.NewProjectMemberService(GetProjectRepository()), nil
	})
	return instance.(*service.ProjectMemberService)
}

func GetReleaseService() *service.ReleaseService {
	instance, _ := di.GetWithNew("release-service", func() (any, error) {
		releases := service.NewReleaseService(service.ReleaseServiceDeps{
			Pool:                mustDb(),
			ReleaseRepo:         GetReleaseRepository(),
			TagRepo:             GetTagRepository(),
			IssueRepo:           GetIssueRepository(),
			UserRepo:            GetUserRepository(),
			AgentRunRepo:        GetAgentRunRepository(),
			AgentTaskRepo:       GetAgentTaskRepository(),
			AgentGwRepo:         GetAgentGatewayRepository(),
			StagePlan:           GetAgentStagePlanService(),
			ProjectSkillService: GetProjectSkillService(),
			AgentTaskConfig:     GetAgentTaskConfigService(),
			Acl:                 GetAclService(),
			HistorySvc:          GetIssueHistoryService(),
		})
		releases.OnReleaseChanged(func(ctx context.Context, idProject, idRelease int64) {
			controller.BroadcastRelease(ctx, GetNotifier(), GetProjectMemberService(), GetReleaseRepository(), idProject, idRelease)
		})
		return releases, nil
	})
	return instance.(*service.ReleaseService)
}

func GetReleaseController() (*controller.ReleaseController, error) {
	instance, err := di.GetWithNew("release-controller", func() (any, error) {
		thinking, err := GetAgentThinkingService()
		if err != nil {
			return nil, err
		}
		return controller.NewReleaseController(controller.ReleaseControllerDeps{
			ReleaseRepo:      GetReleaseRepository(),
			Releases:         GetReleaseService(),
			Acl:              GetAclService(),
			TagCtrl:          GetTagController(),
			AgentRunRepo:     GetAgentRunRepository(),
			AgentTaskRepo:    GetAgentTaskRepository(),
			IssueRepo:        GetIssueRepository(),
			ProjectRepo:      GetProjectRepository(),
			ProjectMemberSvc: GetProjectMemberService(),
			Thinking:         thinking,
			Dispatcher:       GetDispatcher(),
			Notifier:         GetNotifier(),
		}), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*controller.ReleaseController), nil
}

func GetTagService() *service.TagService {
	instance, _ := di.GetWithNew("tag-service", func() (any, error) {
		pool := mustDb()
		return service.NewTagService(pool, GetTagRepository()), nil
	})
	return instance.(*service.TagService)
}

func GetIssueTypeService() *service.IssueTypeService {
	instance, _ := di.GetWithNew("issue-type-service", func() (any, error) {
		pool := mustDb()
		return service.NewIssueTypeService(pool, GetIssueTypeRepository()), nil
	})
	return instance.(*service.IssueTypeService)
}

func GetSprintController() (*controller.SprintController, error) {
	instance, err := di.GetWithNew("sprint-controller", func() (any, error) {
		settings, err := GetAppSettingsService()
		if err != nil {
			return nil, err
		}
		return controller.NewSprintController(GetSprintRepository(), GetStateRepository(), GetSprintService(), GetAclService(), settings), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*controller.SprintController), nil
}

func GetSavedViewController() *controller.SavedViewController {
	instance, _ := di.GetWithNew("saved-view-controller", func() (any, error) {
		return controller.NewSavedViewController(GetSavedViewRepository(), GetAclService()), nil
	})
	return instance.(*controller.SavedViewController)
}

func GetReportService() *report.Service {
	instance, _ := di.GetWithNew("report-service", func() (any, error) {
		pool := mustDb()
		reportRepo := repository.NewReportRepository(pool, GetRunListNotifier())
		return report.NewService(pool, repository.NewReportQueryRepository(pool), reportRepo, GetAgentConversationRepository(), GetProjectRepository(), GetAclService(), report.DefaultLimits(pool)), nil
	})
	return instance.(*report.Service)
}

func GetReportController() *controller.ReportController {
	instance, _ := di.GetWithNew("report-controller", func() (any, error) {
		return controller.NewReportController(GetReportService(), GetAgentConversationService(), GetDispatcher()), nil
	})
	return instance.(*controller.ReportController)
}

func GetAclRepository() *repository.AclRepository {
	instance, _ := di.GetWithNew("acl-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewAclRepository(pool), nil
	})
	return instance.(*repository.AclRepository)
}

func GetApiKeyRepository() *repository.ApiKeyRepository {
	instance, _ := di.GetWithNew("api-key-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewApiKeyRepository(pool), nil
	})
	return instance.(*repository.ApiKeyRepository)
}

func GetIssueService() *service.IssueService {
	instance, _ := di.GetWithNew("issue-service", func() (any, error) {
		pool := mustDb()
		return service.NewIssueService(pool), nil
	})
	return instance.(*service.IssueService)
}

func GetMCPServer() *mcp.MCPServer {
	instance, _ := di.GetWithNew("mcp-server", func() (any, error) {
		return mcp.NewMCPServer(&mcp.Config{PublicBaseURL: mustPublicBaseUrl()}, GetHttpServer()), nil
	})
	return instance.(*mcp.MCPServer)
}

func GetApiKeyService() *service.ApiKeyService {
	instance, _ := di.GetWithNew("api-key-service", func() (any, error) {
		cache := mustCache()
		return service.NewApiKeyService(GetApiKeyRepository(), GetAgentRunRepository(), GetAdvisoryLockRepository(), cache, mustDb()), nil
	})
	return instance.(*service.ApiKeyService)
}

func GetTrackerRepository() *repository.TrackerRepository {
	instance, _ := di.GetWithNew("tracker-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewTrackerRepository(pool), nil
	})
	return instance.(*repository.TrackerRepository)
}

func GetPinRepository() *repository.PinRepository {
	instance, _ := di.GetWithNew("pin-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewPinRepository(pool), nil
	})
	return instance.(*repository.PinRepository)
}

func GetAdvisoryLockRepository() *repository.AdvisoryLockRepository {
	instance, _ := di.GetWithNew("advisory-lock-repository", func() (any, error) {
		return repository.NewAdvisoryLockRepository(mustDb()), nil
	})
	return instance.(*repository.AdvisoryLockRepository)
}

func GetUserService() *service.UserService {
	instance, _ := di.GetWithNew("user-service", func() (any, error) {
		cache := mustCache()
		return service.NewUserService(GetUserRepository(), GetAdvisoryLockRepository(), cache, mustDb(), GetPasswordLoginPolicy), nil
	})
	return instance.(*service.UserService)
}

func GetAclService() *service.AclService {
	instance, _ := di.GetWithNew("acl-service", func() (any, error) {
		cache := mustCache()
		return service.NewAclService(
			GetAclRepository(),
			GetProjectRepository(),
			GetTeamRepository(),
			GetUserRepository(),
			cache,
		), nil
	})
	return instance.(*service.AclService)
}

func GetUserController() *controller.UserController {
	instance, _ := di.GetWithNew("user-controller", func() (any, error) {
		return controller.NewUserController(GetUserService()), nil
	})
	return instance.(*controller.UserController)
}

func GetAdminController() *controller.AdminController {
	instance, _ := di.GetWithNew("admin-controller", func() (any, error) {
		return controller.NewAdminController(
			GetUserService(),
			GetUserRepository(),
			GetProjectRepository(),
			GetApiKeyService(),
			GetAclService(),
			GetNotifier(),
			GetDeactivationService(),
			GetUserChangeGuard,
			mustDb(),
			GetAgentConversationRepository(),
			GetDispatcher(),
		), nil
	})
	return instance.(*controller.AdminController)
}

func GetDeactivationService() *deactivation.Service {
	instance, _ := di.GetWithNew("deactivation-service", func() (any, error) {
		return deactivation.New(
			GetUserService(),
			GetUserRepository(),
			GetProjectRepository(),
			GetAclRepository(),
			GetApiKeyService(),
			GetAclService(),
			GetAgentRunRepository(),
			GetAgentTaskRepository(),
			GetIssueRepository(),
			GetDispatcher(),
			GetNotifier(),
			mustAgentThinkingService(),
			mustDb(),
			GetUserChangeGuard,
		), nil
	})
	return instance.(*deactivation.Service)
}

func GetTeamController() *controller.TeamController {
	instance, _ := di.GetWithNew("team-controller", func() (any, error) {
		return controller.NewTeamController(
			GetTeamRepository(),
			GetAclService(),
			GetNotificationService(),
		), nil
	})
	return instance.(*controller.TeamController)
}

func GetProjectController() *controller.ProjectController {
	instance, _ := di.GetWithNew("project-controller", func() (any, error) {
		pool := mustDb()
		return controller.NewProjectController(
			GetProjectRepository(),
			GetTeamRepository(),
			GetSeverityRepository(),
			GetStateRepository(),
			GetIssueTypeRepository(),
			GetProjectSkillService(),
			GetAclService(),
			pool,
		), nil
	})
	return instance.(*controller.ProjectController)
}

func GetProjectMemberController() *controller.ProjectMemberController {
	instance, _ := di.GetWithNew("project-member-controller", func() (any, error) {
		pool := mustDb()
		return controller.NewProjectMemberController(
			GetAclRepository(),
			GetProjectRepository(),
			GetUserRepository(),
			GetAclService(),
			pool,
		), nil
	})
	return instance.(*controller.ProjectMemberController)
}

func GetAgentRunRepository() *repository.AgentRunRepository {
	instance, _ := di.GetWithNew("agent-run-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewAgentRunRepository(pool, GetRunListNotifier()).
			WithPhaseStateTransitioner(GetPhaseStateTransitioner()).
			WithAgentRunEventListener(GetActivityNotifier()), nil
	})
	return instance.(*repository.AgentRunRepository)
}

func GetAgentTaskRepository() *repository.AgentTaskRepository {
	instance, _ := di.GetWithNew("agent-task-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewAgentTaskRepository(pool, GetRunListNotifier()), nil
	})
	return instance.(*repository.AgentTaskRepository)
}

func GetAgentTaskService() *agent.TaskService {
	instance, _ := di.GetWithNew("agent-task-service", func() (any, error) {
		return agent.NewTaskService(GetAgentTaskRepository()), nil
	})
	return instance.(*agent.TaskService)
}

func GetAgentThinkingService() (*agent.ThinkingService, error) {
	instance, err := di.GetWithNew("agent-thinking-service", func() (any, error) {
		settings, err := GetAppSettingsService()
		if err != nil {
			return nil, err
		}
		return agent.NewThinkingService(
			GetAgentThinkingRepository(),
			GetAgentTaskRepository(),
			GetAgentRunRepository(),
			GetAgentConversationRepository(),
			GetAgentThinkingNotifier(),
			settings,
		), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*agent.ThinkingService), nil
}

func GetAgentThinkingNotifier() *agent.ThinkingNotifier {
	instance, _ := di.GetWithNew("agent-thinking-notifier", func() (any, error) {
		return agent.NewThinkingNotifier(GetNotifier(), GetProjectRepository()), nil
	})
	return instance.(*agent.ThinkingNotifier)
}

func GetAgentThinkingRepository() *repository.AgentThinkingRepository {
	instance, _ := di.GetWithNew("agent-thinking-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewAgentThinkingRepository(pool), nil
	})
	return instance.(*repository.AgentThinkingRepository)
}

func GetAiModelRepository() *repository.AiModelRepository {
	instance, _ := di.GetWithNew("model-without-thinking-repository", func() (any, error) {
		return repository.NewAiModelRepository(mustDb()), nil
	})
	return instance.(*repository.AiModelRepository)
}

func GetAgentGatewayRepository() *repository.AgentGatewayRepository {
	instance, _ := di.GetWithNew("bot-gateway-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewAgentGatewayRepository(pool), nil
	})
	return instance.(*repository.AgentGatewayRepository)
}

func GetAgentConversationRepository() *repository.AgentConversationRepository {
	instance, _ := di.GetWithNew("agent-conversation-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewAgentConversationRepository(pool, GetRunListNotifier()), nil
	})
	return instance.(*repository.AgentConversationRepository)
}

func GetAgentConversationService() *service.AgentConversationService {
	instance, _ := di.GetWithNew("agent-conversation-service", func() (any, error) {
		pool := mustDb()
		return service.NewAgentConversationService(
			pool,
			GetAgentConversationRepository(),
			GetAgentRunRepository(),
			GetAgentTaskRepository(),
			GetUserRepository(),
			GetAgentGatewayRepository(),
			GetProjectRepository(),
			GetAclService(),
			GetAgentTaskConfigService(),
			GetReportService(),
			GetNotifier(),
		), nil
	})
	return instance.(*service.AgentConversationService)
}

func GetRunTokenAuth() *agent.RunTokenAuth {
	instance, _ := di.GetWithNew("run-token-auth", func() (any, error) {
		return agent.NewRunTokenAuth(
			GetAgentRunRepository(),
			GetUserRepository(),
			GetRunKinds(),
		), nil
	})
	return instance.(*agent.RunTokenAuth)
}

func GetGatewayClient() *agent.GatewayClient {
	instance, _ := di.GetWithNew("gateway-client", func() (any, error) {
		return agent.NewGatewayClient(), nil
	})
	return instance.(*agent.GatewayClient)
}

func GetGatewayHealth() *agent.GatewayHealth {
	instance, _ := di.GetWithNew("gateway-health", func() (any, error) {
		return agent.NewGatewayHealth(GetAgentGatewayRepository(), GetGatewayClient()), nil
	})
	return instance.(*agent.GatewayHealth)
}

func GetDispatcher() *agent.Dispatcher {
	instance, _ := di.GetWithNew("dispatcher", func() (any, error) {
		return agent.NewDispatcher(
			GetAgentRunRepository(),
			GetAgentGatewayRepository(),
			GetWikiAgentService(),
			GetRunKinds(),
			GetGatewayClient(),
		), nil
	})
	return instance.(*agent.Dispatcher)
}

// GetRunKindDeps returns the dependencies of the run kinds, for building a registry with one of
// them replaced.
func GetRunKindDeps() agent.RunKindDeps {
	return agent.RunKindDeps{
		Pool:              mustDb(),
		RunRepo:           GetAgentRunRepository(),
		TaskRepo:          GetAgentTaskRepository(),
		AgentGwRepo:       GetAgentGatewayRepository(),
		GitIntRepo:        GetGitIntegrationRepository(),
		IssueRepo:         GetIssueRepository(),
		MessageRepo:       GetMessageRepository(),
		MessageAnchorSvc:  GetMessageAnchorService(),
		ProjectRepo:       GetProjectRepository(),
		UserRepo:          GetUserRepository(),
		ConversationRepo:  GetAgentConversationRepository(),
		SkillService:      GetSkillService(),
		StagePlan:         GetAgentStagePlanService(),
		WikiAgent:         GetWikiAgentService(),
		Proposals:         GetWikiProposalService(),
		Releases:          GetReleaseService(),
		AgentTaskConfig:   GetAgentTaskConfigService(),
		Conversations:     GetAgentConversationService(),
		Reports:           GetReportService(),
		AttachmentLinkSvc: GetAttachmentLinkService(),
		Thinking:          mustAgentThinkingService(),
		Notifier:          GetNotifier(),
	}
}

func GetRunKinds() *agent.RunKinds {
	instance, _ := di.GetWithNew("run-kinds", func() (any, error) {
		return agent.NewRunKinds(GetRunKindDeps()), nil
	})
	return instance.(*agent.RunKinds)
}

func GetHeartbeatSweep() *agent.HeartbeatSweep {
	instance, _ := di.GetWithNew("heartbeat-sweep", func() (any, error) {
		return agent.NewHeartbeatSweep(
			GetAgentTaskRepository(),
			GetAgentRunRepository(),
			GetRunKinds(),
		), nil
	})
	return instance.(*agent.HeartbeatSweep)
}

func GetScheduler() *agent.Scheduler {
	instance, _ := di.GetWithNew("scheduler", func() (any, error) {
		return agent.NewScheduler(
			mustDb(),
			GetAgentRunRepository(),
			GetAgentTaskRepository(),
			GetProjectRepository(),
			GetIssueRepository(),
			GetDispatcher(),
			GetRunKinds(),
			GetNotifier(),
		), nil
	})
	return instance.(*agent.Scheduler)
}

func GetJobScheduler() *scheduler.Scheduler {
	instance, _ := di.GetWithNew("job-scheduler", func() (any, error) {
		return scheduler.New(
			scheduler.Task{
				Name:       "sprint-snapshot",
				Interval:   time.Hour,
				RunOnStart: true,
				Run: func(ctx context.Context) error {
					_, err := GetSprintRepository().UpsertSnapshotsForOpenSprints(ctx)
					return err
				},
			},
			scheduler.Task{
				// Hourly, not weekly: a cancelled or swept stage has no thinking
				// to show until this runs.
				Name:       "agent-thinking-compaction",
				Interval:   time.Hour,
				RunOnStart: true,
				Run: func(ctx context.Context) error {
					thinking, err := GetAgentThinkingService()
					if err != nil {
						return err
					}
					_, err = thinking.CompactOrphaned(ctx)
					return err
				},
			},
			scheduler.Task{
				Name:       "wiki-trash-purge",
				Interval:   24 * time.Hour,
				RunOnStart: true,
				Run: func(ctx context.Context) error {
					_, err := GetWikiService().PurgeExpiredTrash(ctx, time.Now().UTC())
					return err
				},
			},
			scheduler.Task{
				Name:     "attachment-orphan-purge",
				Interval: time.Hour,
				Run: func(ctx context.Context) error {
					_, err := GetAttachmentRepository().DeleteOrphansOlderThan(ctx, time.Now().UTC().Add(-24*time.Hour))
					return err
				},
			},
			scheduler.Task{
				Name:     "agent-thinking-tail-sweep",
				Interval: time.Hour,
				Run: func(_ context.Context) error {
					thinking, err := GetAgentThinkingService()
					if err != nil {
						return err
					}
					thinking.SweepTails()
					return nil
				},
			},
		), nil
	})
	return instance.(*scheduler.Scheduler)
}

func GetAgentRunController() (*controller.AgentRunController, error) {
	instance, err := di.GetWithNew("agent-run-controller", func() (any, error) {
		pool := mustDb()
		thinking, err := GetAgentThinkingService()
		if err != nil {
			return nil, err
		}
		return controller.NewAgentRunController(
			GetAgentRunRepository(),
			GetRunListReader(),
			GetAgentTaskRepository(),
			GetAgentTaskService(),
			thinking,
			GetAgentGatewayRepository(),
			GetIssueRepository(),
			GetProjectRepository(),
			GetAclService(),
			GetAgentStagePlanService(),
			GetAgentTaskConfigService(),
			GetDispatcher(),
			GetRunKinds(),
			GetNotifier(),
			pool,
		), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*controller.AgentRunController), nil
}

func GetAgentGatewayController() *controller.AgentGatewayController {
	instance, _ := di.GetWithNew("bot-gateway-controller", func() (any, error) {
		return controller.NewAgentGatewayController(
			GetAgentGatewayRepository(),
			GetUserRepository(),
			GetAgentTaskConfigService(),
		), nil
	})
	return instance.(*controller.AgentGatewayController)
}

func GetMessageController() (*controller.MessageController, error) {
	instance, err := di.GetWithNew("message-controller", func() (any, error) {
		pool := mustDb()
		return controller.NewMessageController(
			GetMessageRepository(),
			GetTeamRepository(),
			GetProjectRepository(),
			GetUserRepository(),
			GetIssueRepository(),
			GetAgentRunRepository(),
			GetNotifier(),
			GetAclService(),
			GetMessageAccessService(),
			GetMessageAnchorService(),
			GetAttachmentLinkService(),
			GetNotificationService(),
			GetIssueParticipantRepository(),
			pool,
		), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*controller.MessageController), nil
}

func GetMessageAccessService() *service.MessageAccessService {
	instance, _ := di.GetWithNew("message-access-service", func() (any, error) {
		return service.NewMessageAccessService(GetAclService(), GetProjectRepository(), GetUserRepository()), nil
	})
	return instance.(*service.MessageAccessService)
}

func GetMessageAnchorService() *service.MessageAnchorService {
	instance, _ := di.GetWithNew("message-anchor-service", func() (any, error) {
		return service.NewMessageAnchorService(GetMessageRepository()), nil
	})
	return instance.(*service.MessageAnchorService)
}

func GetAttachmentLinkService() *service.AttachmentLinkService {
	instance, _ := di.GetWithNew("attachment-link-service", func() (any, error) {
		return service.NewAttachmentLinkService(GetAttachmentRepository()), nil
	})
	return instance.(*service.AttachmentLinkService)
}

func GetAttachmentService() (*service.AttachmentService, error) {
	instance, err := di.GetWithNew("attachment-service", func() (any, error) {
		settings, err := GetAppSettingsService()
		if err != nil {
			return nil, err
		}
		return service.NewAttachmentService(mustDb(), GetMessageAccessService(), GetWikiService(), GetAttachmentRepository(), GetAttachmentStorage(), settings), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*service.AttachmentService), nil
}

func GetAttachmentTempLinkService() (*service.AttachmentTempLinkService, error) {
	instance, err := di.GetWithNew("attachment-temp-link-service", func() (any, error) {
		cache, err := GetCache()
		if err != nil {
			return nil, err
		}
		attachmentSvc, err := GetAttachmentService()
		if err != nil {
			return nil, err
		}
		return service.NewAttachmentTempLinkService(cache, attachmentSvc, GetUserRepository()), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*service.AttachmentTempLinkService), nil
}

func GetAttachmentController() (*controller.AttachmentController, error) {
	instance, err := di.GetWithNew("attachment-controller", func() (any, error) {
		attachmentSvc, err := GetAttachmentService()
		if err != nil {
			return nil, err
		}
		return controller.NewAttachmentController(attachmentSvc), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*controller.AttachmentController), nil
}

func GetAttachmentTempLinkController() (*controller.AttachmentTempLinkController, error) {
	instance, err := di.GetWithNew("attachment-temp-link-controller", func() (any, error) {
		tempLinkSvc, err := GetAttachmentTempLinkService()
		if err != nil {
			return nil, err
		}
		attachmentSvc, err := GetAttachmentService()
		if err != nil {
			return nil, err
		}
		return controller.NewAttachmentTempLinkController(tempLinkSvc, attachmentSvc), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*controller.AttachmentTempLinkController), nil
}

func GetIssueParticipantRepository() *repository.IssueParticipantRepository {
	instance, _ := di.GetWithNew("issue-participant-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewIssueParticipantRepository(pool), nil
	})
	return instance.(*repository.IssueParticipantRepository)
}

func GetIssueController() *controller.IssueController {
	instance, _ := di.GetWithNew("issue-controller", func() (any, error) {
		pool := mustDb()
		return controller.NewIssueController(
			GetIssueRepository(),
			GetProjectRepository(),
			GetUserRepository(),
			GetStateRepository(),
			GetSeverityRepository(),
			GetIssueTypeRepository(),
			GetIssueParticipantRepository(),
			GetAclService(),
			GetTagService(),
			GetNotificationService(),
			GetCustomFieldValueService(),
			GetHierarchyRollupService(),
			GetIssueHistoryService(),
			pool,
		).WithGitIntRepo(GetGitIntegrationRepository()).WithWiki(GetWikiService()).
			WithAttachments(GetAttachmentLinkService()).
			WithAgentRun(GetAgentRunRepository(), GetAgentTaskRepository(), GetAgentGatewayRepository(),
				GetProjectSkillService(), GetAgentStagePlanService(), GetAgentTaskConfigService(), GetDispatcher(), GetNotifier()), nil
	})
	return instance.(*controller.IssueController)
}

func GetSeverityController() *controller.SeverityController {
	instance, _ := di.GetWithNew("severity-controller", func() (any, error) {
		pool := mustDb()
		return controller.NewSeverityController(GetSeverityRepository(), GetSeverityService(), GetAclService(), GetProjectRepository(), pool), nil
	})
	return instance.(*controller.SeverityController)
}

func GetIssueTypeController() *controller.IssueTypeController {
	instance, _ := di.GetWithNew("issue-type-controller", func() (any, error) {
		pool := mustDb()
		return controller.NewIssueTypeController(GetIssueTypeRepository(), GetIssueTypeService(), GetAclService(), pool), nil
	})
	return instance.(*controller.IssueTypeController)
}

func GetTagController() *controller.TagController {
	instance, _ := di.GetWithNew("tag-controller", func() (any, error) {
		return controller.NewTagController(
			GetTagRepository(), GetTagService(), GetAclService(),
			GetNotifier(), GetProjectMemberService()), nil
	})
	return instance.(*controller.TagController)
}

func GetCustomFieldController() *controller.CustomFieldController {
	instance, _ := di.GetWithNew("custom-field-controller", func() (any, error) {
		return controller.NewCustomFieldController(
			GetCustomFieldRepository(), GetCustomFieldService(), GetAclService(),
			GetNotifier(), GetProjectMemberService()), nil
	})
	return instance.(*controller.CustomFieldController)
}

func GetStateController() *controller.StateController {
	instance, _ := di.GetWithNew("state-controller", func() (any, error) {
		pool := mustDb()
		return controller.NewStateController(GetStateRepository(), GetStateService(), GetAclService(), GetProjectRepository(), pool), nil
	})
	return instance.(*controller.StateController)
}

func GetWebsocketController() *controller.WebsocketController {
	instance, _ := di.GetWithNew("websocket-controller", func() (any, error) {
		return controller.NewWebsocketController(GetNotifier()), nil
	})
	return instance.(*controller.WebsocketController)
}

func GetTrackerController() *controller.TrackerController {
	instance, _ := di.GetWithNew("tracker-controller", func() (any, error) {
		pool := mustDb()
		return controller.NewTrackerController(
			GetAclService(),
			GetTrackerRepository(),
			GetProjectRepository(),
			GetIssueRepository(),
			GetHierarchyRollupService(),
			GetNotifier(),
			pool,
		), nil
	})
	return instance.(*controller.TrackerController)
}

func GetGanttOrderController() *controller.GanttOrderController {
	instance, _ := di.GetWithNew("gantt-order-controller", func() (any, error) {
		pool := mustDb()
		return controller.NewGanttOrderController(GetIssueRepository(), GetAclService(), pool), nil
	})
	return instance.(*controller.GanttOrderController)
}

func GetPinController() *controller.PinController {
	instance, _ := di.GetWithNew("pin-controller", func() (any, error) {
		return controller.NewPinController(GetPinRepository(), GetAclService()), nil
	})
	return instance.(*controller.PinController)
}

func GetIssueRelationRepository() *repository.IssueRelationRepository {
	instance, _ := di.GetWithNew("issue-relation-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewIssueRelationRepository(pool), nil
	})
	return instance.(*repository.IssueRelationRepository)
}

func GetAIProvider() ai.Provider {
	instance, _ := di.GetWithNew("ai-provider", func() (any, error) {
		apiKey := viper.GetString("AI_API_KEY")
		model := viper.GetString("AI_MODEL")
		host := viper.GetString("AI_HOST")
		// AI_TIMEOUT_SECONDS bounds one provider request; <= 0 uses the provider default.
		aiTimeout := time.Duration(viper.GetInt("AI_TIMEOUT_SECONDS")) * time.Second
		// No hardcoded model default: comes solely from AI_MODEL (or AI_QUALITY_MODEL
		// for the checker); unset returns errs.ErrAiNotConfigured.
		switch viper.GetString("AI_PROVIDER") {
		case "gemini":
			return ai.NewGeminiProvider(apiKey, model), nil
		case "openai":
			return ai.NewOpenAIProvider(host, apiKey, model, aiTimeout), nil
		case "ollama":
			return ai.NewOllamaProvider(host, model), nil
		default: // "anthropic" or unset
			return ai.NewAnthropicProvider(host, apiKey, model), nil
		}
	})
	return instance.(ai.Provider)
}

func GetProjectBuilderController() *controller.ProjectBuilderController {
	instance, _ := di.GetWithNew("project-builder-controller", func() (any, error) {
		pool := mustDb()
		cache := mustCache()
		return controller.NewProjectBuilderController(
			pool,
			GetAIProvider(),
			cache,
			GetIssueRepository(),
			GetIssueRelationRepository(),
			GetAclService(),
			GetNotifier(),
			GetHierarchyRollupService(),
		), nil
	})
	return instance.(*controller.ProjectBuilderController)
}

func GetIssueParticipantController() *controller.IssueParticipantController {
	instance, _ := di.GetWithNew("issue-participant-controller", func() (any, error) {
		return controller.NewIssueParticipantController(
			GetIssueParticipantRepository(),
			GetIssueRepository(),
			GetProjectRepository(),
			GetAclService(),
			GetNotifier(),
		), nil
	})
	return instance.(*controller.IssueParticipantController)
}

func GetIssueRelationController() *controller.IssueRelationController {
	instance, _ := di.GetWithNew("issue-relation-controller", func() (any, error) {
		pool := mustDb()
		return controller.NewIssueRelationController(
			GetIssueRelationRepository(),
			GetIssueRepository(),
			GetProjectRepository(),
			GetAclService(),
			GetNotifier(),
			GetHierarchyRollupService(),
			GetIssueHierarchyRepository(),
			GetCustomFieldValueRepository(),
			GetIssueHistoryService(),
			GetIssueRelationNoticeService(),
			pool,
		), nil
	})
	return instance.(*controller.IssueRelationController)
}

func GetIssueRelationNoticeService() *service.IssueRelationNoticeService {
	instance, _ := di.GetWithNew("issue-relation-notice-service", func() (any, error) {
		return service.NewIssueRelationNoticeService(GetProjectMemberService(), GetNotifier()), nil
	})
	return instance.(*service.IssueRelationNoticeService)
}

func GetIssueHierarchyRepository() *repository.IssueHierarchyRepository {
	instance, _ := di.GetWithNew("issue-hierarchy-repository", func() (any, error) {
		return repository.NewIssueHierarchyRepository(mustDb()), nil
	})
	return instance.(*repository.IssueHierarchyRepository)
}

func GetIssueHistoryRepository() *repository.IssueHistoryRepository {
	instance, _ := di.GetWithNew("issue-history-repository", func() (any, error) {
		return repository.NewIssueHistoryRepository(mustDb()), nil
	})
	return instance.(*repository.IssueHistoryRepository)
}

func GetIssueHistoryService() *service.IssueHistoryService {
	instance, _ := di.GetWithNew("issue-history-service", func() (any, error) {
		return service.NewIssueHistoryService(GetIssueHistoryRepository(), GetUserRepository()), nil
	})
	return instance.(*service.IssueHistoryService)
}

func GetIssueHistoryController() *controller.IssueHistoryController {
	instance, _ := di.GetWithNew("issue-history-controller", func() (any, error) {
		return controller.NewIssueHistoryController(GetIssueRepository(), GetIssueHistoryService(), GetAclService()), nil
	})
	return instance.(*controller.IssueHistoryController)
}

func GetHierarchyRollupService() *service.HierarchyRollupService {
	instance, _ := di.GetWithNew("hierarchy-rollup-service", func() (any, error) {
		return service.NewHierarchyRollupService(GetIssueHierarchyRepository(), GetIssueHistoryService()), nil
	})
	return instance.(*service.HierarchyRollupService)
}

func GetSplitService() *service.SplitService {
	instance, _ := di.GetWithNew("split-service", func() (any, error) {
		pool := mustDb()
		return service.NewSplitService(pool, GetAIProvider(), GetIssueRepository(), GetIssueRelationRepository(), GetStateRepository(), GetCustomFieldValueRepository(), GetHierarchyRollupService(), GetIssueHistoryService()), nil
	})
	return instance.(*service.SplitService)
}

func GetSplitController() *controller.SplitController {
	instance, _ := di.GetWithNew("split-controller", func() (any, error) {
		cache := mustCache()
		return controller.NewSplitController(GetSplitService(), GetAclService(), cache, GetIssueRepository(), GetProjectRepository(), GetNotifier(), GetIssueRelationNoticeService()), nil
	})
	return instance.(*controller.SplitController)
}

func GetNotificationRepository() *repository.NotificationRepository {
	instance, _ := di.GetWithNew("notification-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewNotificationRepository(pool), nil
	})
	return instance.(*repository.NotificationRepository)
}

func GetNotificationService() *service.NotificationService {
	instance, _ := di.GetWithNew("notification-service", func() (any, error) {
		return service.NewNotificationService(GetNotificationRepository(), GetUserRepository(), GetNotifier()), nil
	})
	return instance.(*service.NotificationService)
}

func GetNotificationController() *controller.NotificationController {
	instance, _ := di.GetWithNew("notification-controller", func() (any, error) {
		return controller.NewNotificationController(GetNotificationRepository()), nil
	})
	return instance.(*controller.NotificationController)
}

func GetQualityRepository() *repository.QualityRepository {
	instance, _ := di.GetWithNew("quality-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewQualityRepository(pool), nil
	})
	return instance.(*repository.QualityRepository)
}

func GetQualityService() *service.QualityService {
	instance, _ := di.GetWithNew("quality-service", func() (any, error) {
		return service.NewQualityService(GetAIProvider(), GetQualityRepository(), GetIssueRepository()), nil
	})
	return instance.(*service.QualityService)
}

func GetQualityController() *controller.QualityController {
	instance, _ := di.GetWithNew("quality-controller", func() (any, error) {
		cache := mustCache()
		return controller.NewQualityController(GetQualityService(), GetAclService(), GetIssueRepository(), cache), nil
	})
	return instance.(*controller.QualityController)
}

func GetMyIssuesController() *controller.MyIssuesController {
	instance, _ := di.GetWithNew("my-issues-controller", func() (any, error) {
		return controller.NewMyIssuesController(GetIssueRepository()), nil
	})
	return instance.(*controller.MyIssuesController)
}

func GetIssueLinkRepository() *repository.IssueLinkRepository {
	instance, _ := di.GetWithNew("issue-link-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewIssueLinkRepository(pool), nil
	})
	return instance.(*repository.IssueLinkRepository)
}

func GetIssueLinkController() *controller.IssueLinkController {
	instance, _ := di.GetWithNew("issue-link-controller", func() (any, error) {
		return controller.NewIssueLinkController(GetIssueLinkService()), nil
	})
	return instance.(*controller.IssueLinkController)
}

func GetIssueLinkService() *service.IssueLinkService {
	instance, _ := di.GetWithNew("issue-link-service", func() (any, error) {
		return service.NewIssueLinkService(
			GetAclService(),
			GetIssueLinkRepository(),
			GetStateRepository(),
			GetSeverityRepository(),
			GetIssueTypeRepository(),
			GetProjectRepository(),
		), nil
	})
	return instance.(*service.IssueLinkService)
}

func GetGitIntegrationRepository() *repository.GitIntegrationRepository {
	instance, _ := di.GetWithNew("git-integration-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewGitIntegrationRepository(pool), nil
	})
	return instance.(*repository.GitIntegrationRepository)
}

func GetDiffCache() *githost.DiffCache {
	instance, _ := di.GetWithNew("diff-cache", func() (any, error) {
		return githost.NewDiffCache(500, 200, 200), nil
	})
	return instance.(*githost.DiffCache)
}

func GetGitIntegrationController() *controller.GitIntegrationController {
	instance, _ := di.GetWithNew("git-integration-controller", func() (any, error) {
		return controller.NewGitIntegrationController(
			GetGitIntegrationRepository(),
			GetAclService(),
			GetDiffCache(),
		), nil
	})
	return instance.(*controller.GitIntegrationController)
}

func GetMergePoller() *agent.MergePoller {
	instance, _ := di.GetWithNew("merge-poller", func() (any, error) {
		return agent.NewMergePoller(
			GetAgentRunRepository(),
			GetProjectRepository(),
			GetGitIntegrationRepository(),
			GetIssueRepository(),
			GetStateRepository(),
			GetPhaseStateTransitioner(),
			GetRunKinds(),
			GetNotifier(),
		), nil
	})
	return instance.(*agent.MergePoller)
}

func GetWorkflowEventMapRepository() *repository.WorkflowEventMapRepository {
	instance, _ := di.GetWithNew("workflow-event-map-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewWorkflowEventMapRepository(pool), nil
	})
	return instance.(*repository.WorkflowEventMapRepository)
}

func GetSkillRepository() *repository.SkillRepository {
	instance, _ := di.GetWithNew("skill-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewSkillRepository(pool), nil
	})
	return instance.(*repository.SkillRepository)
}

func GetProjectSkillRepository() *repository.ProjectSkillRepository {
	instance, _ := di.GetWithNew("project-skill-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewProjectSkillRepository(pool), nil
	})
	return instance.(*repository.ProjectSkillRepository)
}

func GetSkillService() *service.SkillService {
	instance, _ := di.GetWithNew("skill-service", func() (any, error) {
		return service.NewSkillService(GetSkillRepository(), GetProjectSkillRepository()), nil
	})
	return instance.(*service.SkillService)
}

func GetProjectSkillService() *service.ProjectSkillService {
	instance, _ := di.GetWithNew("project-skill-service", func() (any, error) {
		return service.NewProjectSkillService(GetProjectSkillRepository(), GetSkillRepository()), nil
	})
	return instance.(*service.ProjectSkillService)
}

func GetAgentStagePlanService() *service.AgentStagePlanService {
	instance, _ := di.GetWithNew("stage-plan-service", func() (any, error) {
		pool := mustDb()
		return service.NewAgentStagePlanService(pool, GetAgentRunRepository(), GetAgentTaskRepository()), nil
	})
	return instance.(*service.AgentStagePlanService)
}

func GetProjectSkillController() *controller.ProjectSkillController {
	instance, _ := di.GetWithNew("project-skill-controller", func() (any, error) {
		return controller.NewProjectSkillController(
			GetProjectSkillRepository(),
			GetProjectSkillService(),
			GetAclService(),
		), nil
	})
	return instance.(*controller.ProjectSkillController)
}

func GetAgentOverviewRepository() *repository.AgentOverviewRepository {
	instance, _ := di.GetWithNew("agent-overview-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewAgentOverviewRepository(pool), nil
	})
	return instance.(*repository.AgentOverviewRepository)
}

func GetAgentThinkingController() (*controller.AgentThinkingController, error) {
	instance, err := di.GetWithNew("agent-thinking-controller", func() (any, error) {
		thinking, err := GetAgentThinkingService()
		if err != nil {
			return nil, err
		}
		return controller.NewAgentThinkingController(
			thinking,
			GetAgentTaskService(),
			GetAgentRunRepository(),
			GetAgentTaskRepository(),
			GetAgentConversationService(),
			GetAclService(),
		), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*controller.AgentThinkingController), nil
}

func GetAgentConversationController() *controller.AgentConversationController {
	instance, _ := di.GetWithNew("agent-conversation-controller", func() (any, error) {
		return controller.NewAgentConversationController(GetAgentConversationService(), GetDispatcher(), GetRunKinds()), nil
	})
	return instance.(*controller.AgentConversationController)
}

func GetAgentOverviewController() *controller.AgentOverviewController {
	instance, _ := di.GetWithNew("agent-overview-controller", func() (any, error) {
		return controller.NewAgentOverviewController(
			GetAgentOverviewRepository(),
			GetAgentTaskConfigService(),
			GetAclService(),
		), nil
	})
	return instance.(*controller.AgentOverviewController)
}

func GetAgentFleetRepository() *repository.AgentFleetRepository {
	instance, _ := di.GetWithNew("agent-fleet-repository", func() (any, error) {
		return repository.NewAgentFleetRepository(mustDb()), nil
	})
	return instance.(*repository.AgentFleetRepository)
}

func GetFleetReader() *agent.FleetReader {
	instance, _ := di.GetWithNew("agent-fleet-reader", func() (any, error) {
		return agent.NewFleetReader(mustDb(), GetAgentFleetRepository(), GetGatewayHealth()), nil
	})
	return instance.(*agent.FleetReader)
}

func GetFleetNotifier() *agent.FleetNotifier {
	instance, _ := di.GetWithNew("agent-fleet-notifier", func() (any, error) {
		return agent.NewFleetNotifier(GetFleetReader(), GetAclService(), GetNotifier()), nil
	})
	return instance.(*agent.FleetNotifier)
}

func GetAgentActivityRepository() *repository.AgentActivityRepository {
	instance, _ := di.GetWithNew("agent-activity-repository", func() (any, error) {
		return repository.NewAgentActivityRepository(mustDb()), nil
	})
	return instance.(*repository.AgentActivityRepository)
}

func GetActivityReader() *agent.ActivityReader {
	instance, _ := di.GetWithNew("agent-activity-reader", func() (any, error) {
		return agent.NewActivityReader(GetAgentActivityRepository()), nil
	})
	return instance.(*agent.ActivityReader)
}

func GetActivityNotifier() *agent.ActivityNotifier {
	instance, _ := di.GetWithNew("agent-activity-notifier", func() (any, error) {
		return agent.NewActivityNotifier(GetActivityReader(), GetAclService(), GetNotifier()), nil
	})
	return instance.(*agent.ActivityNotifier)
}

func GetAgentRunListRepository() *repository.AgentRunListRepository {
	instance, _ := di.GetWithNew("agent-run-list-repository", func() (any, error) {
		return repository.NewAgentRunListRepository(mustDb()), nil
	})
	return instance.(*repository.AgentRunListRepository)
}

func GetRunListReader() *agent.RunListReader {
	instance, _ := di.GetWithNew("agent-run-list-reader", func() (any, error) {
		return agent.NewRunListReader(mustDb(), GetAgentRunListRepository(), GetAgentFleetRepository()), nil
	})
	return instance.(*agent.RunListReader)
}

func GetRunListNotifier() *agent.RunListNotifier {
	instance, _ := di.GetWithNew("agent-run-list-notifier", func() (any, error) {
		// The shared project repository reports to this notifier, so the notifier needs one of its own.
		return agent.NewRunListNotifier(GetRunListReader(), repository.NewProjectRepository(mustDb(), nil), GetNotifier()), nil
	})
	return instance.(*agent.RunListNotifier)
}

func GetAgentActivityController() *controller.AgentActivityController {
	instance, _ := di.GetWithNew("agent-activity-controller", func() (any, error) {
		return controller.NewAgentActivityController(GetActivityReader(), GetAclService()), nil
	})
	return instance.(*controller.AgentActivityController)
}

func GetAgentFleetController() *controller.AgentFleetController {
	instance, _ := di.GetWithNew("agent-fleet-controller", func() (any, error) {
		return controller.NewAgentFleetController(GetFleetReader(), GetFleetNotifier(), GetAclService()), nil
	})
	return instance.(*controller.AgentFleetController)
}

func GetSkillController() *controller.SkillController {
	instance, _ := di.GetWithNew("skill-controller", func() (any, error) {
		return controller.NewSkillController(GetSkillService()), nil
	})
	return instance.(*controller.SkillController)
}

func GetPhaseStateTransitioner() *agent.PhaseStateTransitioner {
	instance, _ := di.GetWithNew("workflow-event-mirror", func() (any, error) {
		return agent.NewPhaseStateTransitioner(
			GetWorkflowEventMapRepository(),
			GetIssueRepository(),
			GetStateRepository(),
			GetProjectRepository(),
			GetNotifier(),
			GetIssueHistoryService(),
			mustDb(),
		), nil
	})
	return instance.(*agent.PhaseStateTransitioner)
}

func GetWorkflowEventMapController() *controller.WorkflowEventMapController {
	instance, _ := di.GetWithNew("workflow-event-map-controller", func() (any, error) {
		return controller.NewWorkflowEventMapController(
			GetWorkflowEventMapRepository(),
			GetStateRepository(),
			GetAclService(),
		), nil
	})
	return instance.(*controller.WorkflowEventMapController)
}

func GetHealthController() *controller.HealthController {
	instance, _ := di.GetWithNew("health-controller", func() (any, error) {
		pool := mustDb()
		cache := mustCache()
		checks := []controller.HealthCheck{
			{Name: "db", Ping: func(ctx context.Context) error { return pool.Ping(ctx) }},
			{Name: "cache", Ping: func(ctx context.Context) error { return cache.Ping(ctx).Err() }},
		}
		return controller.NewHealthController(checks), nil
	})
	return instance.(*controller.HealthController)
}

func GetApiKeyController() (*controller.ApiKeyController, error) {
	instance, err := di.GetWithNew("api-key-controller", func() (any, error) {
		settings, err := GetAppSettingsService()
		if err != nil {
			return nil, err
		}
		return controller.NewApiKeyController(GetApiKeyService(), settings), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*controller.ApiKeyController), nil
}

func GetVersionController() *controller.VersionController {
	instance, _ := di.GetWithNew("version-controller", func() (any, error) {
		return controller.NewVersionController(), nil
	})
	return instance.(*controller.VersionController)
}

func GetRouter() (*router.Router, error) {
	instance, err := di.GetWithNew("router", func() (any, error) {
		if _, err := GetDb(); err != nil {
			return nil, err
		}

		if _, err := GetCache(); err != nil {
			return nil, err
		}

		appSettingsController, err := GetAppSettingsController()
		if err != nil {
			return nil, err
		}

		plantUmlController, err := GetPlantUmlController()
		if err != nil {
			return nil, err
		}

		sprintController, err := GetSprintController()
		if err != nil {
			return nil, err
		}

		apiKeyController, err := GetApiKeyController()
		if err != nil {
			return nil, err
		}

		agentRunController, err := GetAgentRunController()
		if err != nil {
			return nil, err
		}

		agentThinkingController, err := GetAgentThinkingController()
		if err != nil {
			return nil, err
		}

		releaseController, err := GetReleaseController()
		if err != nil {
			return nil, err
		}

		attachmentController, err := GetAttachmentController()
		if err != nil {
			return nil, err
		}

		attachmentTempLinkController, err := GetAttachmentTempLinkController()
		if err != nil {
			return nil, err
		}

		messageController, err := GetMessageController()
		if err != nil {
			return nil, err
		}

		return router.New(
			GetHttpServer(),
			GetBaseLogger(),
			GetUserService(),
			GetApiKeyService(),
			GetRunTokenAuth(),
			GetUserController(),
			GetTeamController(),
			GetProjectController(),
			GetProjectMemberController(),
			messageController,
			attachmentController,
			attachmentTempLinkController,
			GetWebsocketController(),
			GetIssueController(),
			GetSeverityController(),
			GetIssueTypeController(),
			GetCustomFieldController(),
			GetTagController(),
			releaseController,
			GetWikiController(),
			GetWikiAgentController(),
			GetWikiProposalController(),
			GetStateController(),
			sprintController,
			GetSavedViewController(),
			GetReportController(),
			GetTrackerController(),
			GetPinController(),
			GetIssueRelationController(),
			GetIssueHistoryController(),
			GetGanttOrderController(),
			GetIssueParticipantController(),
			GetProjectBuilderController(),
			GetSplitController(),
			GetQualityController(),
			GetNotificationController(),
			GetAdminController(),
			GetMyIssuesController(),
			GetIssueLinkController(),
			GetGitIntegrationController(),
			agentRunController,
			agentThinkingController,
			GetAgentConversationController(),
			GetAgentGatewayController(),
			GetWorkflowEventMapController(),
			GetSkillController(),
			GetProjectSkillController(),
			GetAgentOverviewController(),
			GetAgentFleetController(),
			GetAgentActivityController(),
			appSettingsController,
			plantUmlController,
			GetLicenseController(),
			apiKeyController,
			GetHealthController(),
			GetVersionController(),
			GetMCPServer().Handler(),
			GetAuthMethodsController(),
			GetRouteExtension(),
		), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*router.Router), nil
}

func GetAppSettingsRepository() *repository.AppSettingsRepository {
	instance, _ := di.GetWithNew("app-settings-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewAppSettingsRepository(pool), nil
	})
	return instance.(*repository.AppSettingsRepository)
}

// GetLicenseProvider returns the entitlement source. The free build keeps the
// Free default, which entitles nothing and never calls out.
func GetLicenseProvider() license.Provider {
	instance, _ := di.GetWithNew("license-provider", func() (any, error) {
		return license.Free{}, nil
	})
	return instance.(license.Provider)
}

// SetLicenseProvider installs a paid entitlement source. It must run before
// anything resolves the provider.
func SetLicenseProvider(provider license.Provider) {
	di.Set("license-provider", provider)
}

func GetPasswordLoginPolicy() authpolicy.PasswordLoginPolicy {
	instance, _ := di.GetWithNew("password-login-policy", func() (any, error) {
		return authpolicy.Free{}, nil
	})
	return instance.(authpolicy.PasswordLoginPolicy)
}

func SetPasswordLoginPolicy(policy authpolicy.PasswordLoginPolicy) {
	di.Set("password-login-policy", policy)
}

func GetUserChangeGuard() authpolicy.UserChangeGuard {
	instance, _ := di.GetWithNew("user-change-guard", func() (any, error) {
		return authpolicy.Free{}, nil
	})
	return instance.(authpolicy.UserChangeGuard)
}

func SetUserChangeGuard(guard authpolicy.UserChangeGuard) {
	di.Set("user-change-guard", guard)
}

func GetAuthMethodsProvider() authpolicy.AuthMethodsProvider {
	instance, _ := di.GetWithNew("auth-methods-provider", func() (any, error) {
		return authpolicy.Free{}, nil
	})
	return instance.(authpolicy.AuthMethodsProvider)
}

func SetAuthMethodsProvider(provider authpolicy.AuthMethodsProvider) {
	di.Set("auth-methods-provider", provider)
}

// SetRouteExtension must run before the router is built.
func GetRouteExtension() router.Extension {
	instance, _ := di.GetWithNew("route-extension", func() (any, error) {
		return router.Extension(router.NoExtension), nil
	})
	return instance.(router.Extension)
}

func SetRouteExtension(extension router.Extension) {
	di.Set("route-extension", extension)
}

func GetAuthMethodsController() *controller.AuthMethodsController {
	instance, _ := di.GetWithNew("auth-methods-controller", func() (any, error) {
		return controller.NewAuthMethodsController(GetAuthMethodsProvider), nil
	})
	return instance.(*controller.AuthMethodsController)
}

func GetLicenseController() *controller.LicenseController {
	instance, _ := di.GetWithNew("license-controller", func() (any, error) {
		return controller.NewLicenseController(GetLicenseProvider()), nil
	})
	return instance.(*controller.LicenseController)
}

func GetAppSettingsService() (*service.AppSettingsService, error) {
	instance, err := di.GetWithNew("app-settings-service", func() (any, error) {
		svc := service.NewAppSettingsService(GetAppSettingsRepository())
		if err := svc.Load(context.Background()); err != nil {
			return nil, fmt.Errorf("loading app settings at boot: %w", err)
		}
		return svc, nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*service.AppSettingsService), nil
}

func GetAppSettingsController() (*controller.AppSettingsController, error) {
	instance, err := di.GetWithNew("app-settings-controller", func() (any, error) {
		svc, err := GetAppSettingsService()
		if err != nil {
			return nil, err
		}
		return controller.NewAppSettingsController(svc, mustDb()), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*controller.AppSettingsController), nil
}

func GetWikiService() *service.WikiService {
	instance, _ := di.GetWithNew("wiki-service", func() (any, error) {
		pool := mustDb()
		cache, err := GetCache()
		if err != nil {
			return nil, err
		}
		settings, err := GetAppSettingsService()
		if err != nil {
			return nil, err
		}
		return service.NewWikiService(pool, GetWikiSpaceRepository(), GetWikiPageRepository(),
			GetWikiPageVersionRepository(), GetWikiPageDraftRepository(), GetWikiPageLinkRepository(), GetWikiIssuePageRepository(),
			GetWikiProposalRepository(), GetProjectRepository(), settings, GetAclService(), GetNotifier(), cache, GetAttachmentLinkService()), nil
	})
	return instance.(*service.WikiService)
}

func GetAgentRunWikiReadRepository() *repository.AgentRunWikiReadRepository {
	instance, _ := di.GetWithNew("agent-run-wiki-read-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewAgentRunWikiReadRepository(pool), nil
	})
	return instance.(*repository.AgentRunWikiReadRepository)
}

func GetWikiAgentService() *service.WikiAgentService {
	instance, _ := di.GetWithNew("wiki-agent-service", func() (any, error) {
		return service.NewWikiAgentService(GetWikiService(), GetAgentRunWikiReadRepository(),
			GetAgentRunRepository(), GetAgentTaskRepository()), nil
	})
	return instance.(*service.WikiAgentService)
}

func GetWikiAgentController() *controller.WikiAgentController {
	instance, _ := di.GetWithNew("wiki-agent-controller", func() (any, error) {
		return controller.NewWikiAgentController(GetWikiAgentService()), nil
	})
	return instance.(*controller.WikiAgentController)
}

func GetWikiProposalRepository() *repository.WikiProposalRepository {
	instance, _ := di.GetWithNew("wiki-proposal-repository", func() (any, error) {
		pool := mustDb()
		return repository.NewWikiProposalRepository(pool), nil
	})
	return instance.(*repository.WikiProposalRepository)
}

func GetWikiProposalService() *service.WikiProposalService {
	instance, _ := di.GetWithNew("wiki-proposal-service", func() (any, error) {
		return service.NewWikiProposalService(GetWikiService(), GetWikiAgentService(), GetWikiProposalRepository(),
			GetIssueRepository(), GetMessageRepository(), GetUserRepository(), GetNotificationService()), nil
	})
	return instance.(*service.WikiProposalService)
}

func GetWikiProposalController() *controller.WikiProposalController {
	instance, _ := di.GetWithNew("wiki-proposal-controller", func() (any, error) {
		return controller.NewWikiProposalController(GetWikiProposalService()), nil
	})
	return instance.(*controller.WikiProposalController)
}

func GetWikiController() *controller.WikiController {
	instance, _ := di.GetWithNew("wiki-controller", func() (any, error) {
		return controller.NewWikiController(GetWikiService()), nil
	})
	return instance.(*controller.WikiController)
}

func GetPlantUmlService() (*service.PlantUmlService, error) {
	instance, err := di.GetWithNew("plantuml-service", func() (any, error) {
		settings, err := GetAppSettingsService()
		if err != nil {
			return nil, err
		}
		return service.NewPlantUmlService(settings, mustCache()), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*service.PlantUmlService), nil
}

func GetPlantUmlController() (*controller.PlantUmlController, error) {
	instance, err := di.GetWithNew("plantuml-controller", func() (any, error) {
		svc, err := GetPlantUmlService()
		if err != nil {
			return nil, err
		}
		return controller.NewPlantUmlController(svc), nil
	})
	if err != nil {
		return nil, err
	}
	return instance.(*controller.PlantUmlController), nil
}
