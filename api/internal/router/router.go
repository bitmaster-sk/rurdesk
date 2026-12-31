package router

import (
	"net/http"

	"github.com/bitmaster-sk/rurdesk/api/internal/controller"
	"github.com/bitmaster-sk/rurdesk/api/internal/middleware"
	"github.com/gin-gonic/gin"
	"github.com/rs/zerolog"
	"github.com/spf13/viper"
)

type Router struct {
	engine *gin.Engine
}

func New(
	engine *gin.Engine,
	baseLogger zerolog.Logger,
	sessionAuth middleware.SessionAuthenticator,
	apiKeyAuth middleware.ApiKeyAuthenticator,
	runTokenAuth middleware.RunTokenAuthenticator,
	userCtrl *controller.UserController,
	teamCtrl *controller.TeamController,
	projectCtrl *controller.ProjectController,
	memberCtrl *controller.ProjectMemberController,
	msgCtrl *controller.MessageController,
	attachmentCtrl *controller.AttachmentController,
	attachmentTempLinkCtrl *controller.AttachmentTempLinkController,
	wsCtrl *controller.WebsocketController,
	issueCtrl *controller.IssueController,
	sevCtrl *controller.SeverityController,
	itCtrl *controller.IssueTypeController,
	cfCtrl *controller.CustomFieldController,
	tagCtrl *controller.TagController,
	releaseCtrl *controller.ReleaseController,
	wikiCtrl *controller.WikiController,
	wikiAgentCtrl *controller.WikiAgentController,
	wikiProposalCtrl *controller.WikiProposalController,
	stateCtrl *controller.StateController,
	sprintCtrl *controller.SprintController,
	savedViewCtrl *controller.SavedViewController,
	reportCtrl *controller.ReportController,
	trackerCtrl *controller.TrackerController,
	pinCtrl *controller.PinController,
	irc *controller.IssueRelationController,
	issueHistoryCtrl *controller.IssueHistoryController,
	ganttOrderCtrl *controller.GanttOrderController,
	participantCtrl *controller.IssueParticipantController,
	pbCtrl *controller.ProjectBuilderController,
	splitCtrl *controller.SplitController,
	qualityCtrl *controller.QualityController,
	notifCtrl *controller.NotificationController,
	adminCtrl *controller.AdminController,
	myIssuesCtrl *controller.MyIssuesController,
	issueLinkCtrl *controller.IssueLinkController,
	gitIntCtrl *controller.GitIntegrationController,
	agentRunCtrl *controller.AgentRunController,
	agentThinkingCtrl *controller.AgentThinkingController,
	agentConversationCtrl *controller.AgentConversationController,
	agentGwCtrl *controller.AgentGatewayController,
	workflowEventMapCtrl *controller.WorkflowEventMapController,
	skillCtrl *controller.SkillController,
	projectSkillCtrl *controller.ProjectSkillController,
	agentOverviewCtrl *controller.AgentOverviewController,
	agentFleetCtrl *controller.AgentFleetController,
	agentActivityCtrl *controller.AgentActivityController,
	appSettingsCtrl *controller.AppSettingsController,
	plantUmlCtrl *controller.PlantUmlController,
	licenseCtrl *controller.LicenseController,
	apiKeyCtrl *controller.ApiKeyController,
	healthCtrl *controller.HealthController,
	versionCtrl *controller.VersionController,
	mcpHandler http.Handler,
	authMethodsCtrl *controller.AuthMethodsController,
	extend Extension,
) *Router {
	// Health probes and MCP are registered before the global middleware: health
	// polling must not spam the request log, and MCP's long-lived SSE streams
	// must bypass the logger (flushes only on close) and the CORS OPTIONS
	// short-circuit.
	engine.GET("/healthz", healthCtrl.Live)
	engine.GET("/healthz/ready", healthCtrl.Ready)
	registerMCPHandler(engine, mcpHandler)

	engine.Use(middleware.Logger(baseLogger))
	engine.Use(middleware.Cors())
	// Renders a uniform {code, message, translateKey} body for any handler that
	// signalled failure via c.Error + c.Status without writing its own body.
	engine.Use(middleware.ErrorRenderer())

	api := engine.Group("/api")

	pub := api.Group("/public")
	pub.POST("/register", userCtrl.Register)
	pub.POST("/login", userCtrl.Login)
	pub.GET("/attachment-temp-link/:token", attachmentTempLinkCtrl.RedeemDownload)
	pub.PUT("/attachment-temp-link/:token", attachmentTempLinkCtrl.RedeemUpload)
	pub.GET("/auth/methods", authMethodsCtrl.Get)

	auth := middleware.Auth(sessionAuth, apiKeyAuth, runTokenAuth)
	pri := api.Group("/private", auth)
	// Requests that control an agent run belong here, not in pri: an agent must not approve its own work.
	human := pri.Group("", middleware.HumanOnly())

	pri.GET("/user", userCtrl.GetByToken)
	pri.GET("/users", userCtrl.ListUsers)
	pri.PATCH("/user", userCtrl.UpdateUser)
	pri.PUT("/user/password", userCtrl.ChangePassword)
	pri.DELETE("/logout", userCtrl.Logout)

	pri.GET("/user/api-key", apiKeyCtrl.List)
	pri.POST("/user/api-key", apiKeyCtrl.Create)
	pri.POST("/user/api-key/:idApiKey/token", apiKeyCtrl.Regenerate)
	pri.DELETE("/user/api-key/:idApiKey", apiKeyCtrl.Revoke)

	// App settings — readable by any authenticated user (clients need page sizes)
	pri.GET("/settings", appSettingsCtrl.Get)

	// PlantUML rendering — any authenticated user, proxying to the configured server.
	pri.POST("/plantuml/svg", plantUmlCtrl.Render)

	pri.GET("/license", licenseCtrl.Get)

	pri.GET("/skills", skillCtrl.List)
	pri.GET("/agent/run-kinds", skillCtrl.RunKinds)

	// Admin (global instance admin only)
	admin := pri.Group("/admin", middleware.AdminOnly())
	admin.PATCH("/settings", appSettingsCtrl.Update)
	admin.GET("/version", versionCtrl.Get)
	admin.GET("/user", adminCtrl.ListUsers)
	admin.POST("/user", adminCtrl.CreateUser)
	admin.PATCH("/user/:idUser", adminCtrl.UpdateUser)
	admin.DELETE("/user/:idUser", adminCtrl.DeleteUser)
	admin.PUT("/user/:idUser/password", adminCtrl.SetPassword)
	admin.GET("/user/:idUser/api-key", adminCtrl.GetAgentApiKey)
	admin.POST("/user/:idUser/api-key", adminCtrl.CreateAgentApiKey)
	admin.POST("/user/:idUser/api-key/token", adminCtrl.RegenerateAgentApiKey)
	admin.DELETE("/user/:idUser/api-key", adminCtrl.RevokeAgentApiKey)

	admin.GET("/skills/:idSkill", skillCtrl.Get)
	admin.POST("/skills", skillCtrl.Create)
	admin.PATCH("/skills/:idSkill", skillCtrl.Update)
	admin.DELETE("/skills/:idSkill", skillCtrl.Delete)
	admin.POST("/skills/:idSkill/restore", skillCtrl.Restore)

	// Agent gateway (1:1 with agent user)
	admin.GET("/user/:idUser/gateway", agentGwCtrl.GetAgentGateway)
	admin.POST("/user/:idUser/gateway", agentGwCtrl.CreateAgentGateway)
	admin.PATCH("/user/:idUser/gateway", agentGwCtrl.UpdateAgentGateway)
	admin.POST("/user/:idUser/gateway/token", agentGwCtrl.RegenerateGatewayToken)
	admin.DELETE("/user/:idUser/gateway", agentGwCtrl.DeleteAgentGateway)

	// Team — management is instance-admin only
	admin.POST("/team", teamCtrl.CreateTeam)
	admin.PATCH("/team", teamCtrl.UpdateTeam)
	admin.DELETE("/team", teamCtrl.DeleteTeam)
	admin.GET("/team/:idTeam/member", teamCtrl.GetTeamMembers)
	admin.POST("/team/member", teamCtrl.AddTeamMember)
	admin.DELETE("/team/member", teamCtrl.DeleteTeamMember)

	// Team — reads for any authenticated user
	pri.GET("/team", teamCtrl.GetAllTeams)                      // all teams (project-member dropdowns, admin screen)
	pri.GET("/team/my", teamCtrl.GetMyTeams)                    // caller's teams (chat menu)
	pri.GET("/team/:idTeam/members", teamCtrl.GetMyTeamMembers) // members of a team (caller must be a member)

	pri.GET("/message", msgCtrl.GetMessages)
	pri.GET("/message/unread", msgCtrl.GetUnreadMessages)
	pri.POST("/message", msgCtrl.CreateMessage)
	pri.POST("/message/read", msgCtrl.SetReadMessages)
	pri.PATCH("/message/:id", msgCtrl.UpdateMessage)

	pri.POST("/attachment", attachmentCtrl.Upload)
	pri.GET("/attachment/:id", attachmentCtrl.Download)
	pri.GET("/attachment/:id/download-temp-link", attachmentTempLinkCtrl.IssueDownloadTempLink)
	pri.GET("/issue/:idIssue/attachment", attachmentCtrl.ListIssueAttachments)
	pri.POST("/issue/:idIssue/attachment/upload-temp-link", attachmentTempLinkCtrl.IssueUploadTempLink)

	pri.GET("/project", projectCtrl.GetProjects)
	pri.GET("/project/:idProject", projectCtrl.GetProject)
	pri.GET("/project/:idProject/members", projectCtrl.GetProjectMembers)
	pri.GET("/project/:idProject/user-role", projectCtrl.GetUserRole)
	pri.POST("/project", projectCtrl.CreateProject)
	pri.PATCH("/project", projectCtrl.UpdateProject)
	pri.DELETE("/project/:idProject", projectCtrl.DeleteProject)

	// Project member management
	pri.GET("/project/:idProject/member", memberCtrl.GetMembers)
	pri.POST("/project/:idProject/member/user", memberCtrl.AddUser)
	pri.PATCH("/project/:idProject/member/user/:idUser", memberCtrl.UpdateUserRole)
	pri.DELETE("/project/:idProject/member/user/:idUser", memberCtrl.RemoveUser)
	pri.POST("/project/:idProject/member/team", memberCtrl.AddTeam)
	pri.PATCH("/project/:idProject/member/team/:idTeam", memberCtrl.UpdateTeamRole)
	pri.DELETE("/project/:idProject/member/team/:idTeam", memberCtrl.RemoveTeam)

	pri.GET("/project/:idProject/issue", issueCtrl.GetIssues)
	pri.GET("/project/:idProject/issue/:idIssuePublic", issueCtrl.GetIssue)
	pri.POST("/project/:idProject/issue", issueCtrl.CreateIssue)
	pri.PATCH("/project/:idProject/issue/batch", issueCtrl.BulkEditIssues)
	pri.PATCH("/project/:idProject/issue/:idIssuePublic", issueCtrl.EditIssue)
	pri.DELETE("/project/:idProject/issue/:idIssuePublic", issueCtrl.DeleteIssue)
	pri.PUT("/project/:idProject/gantt-order", ganttOrderCtrl.Reorder)

	pri.GET("/project/:idProject/sprint", sprintCtrl.List)
	pri.POST("/project/:idProject/sprint", sprintCtrl.Create)
	pri.PATCH("/project/:idProject/issue/:idIssuePublic/sprint", sprintCtrl.AssignIssue)
	pri.PATCH("/sprint/:idSprint", sprintCtrl.Edit)
	pri.DELETE("/sprint/:idSprint", sprintCtrl.Delete)
	pri.POST("/sprint/:idSprint/close", sprintCtrl.Close)
	pri.GET("/sprint/:idSprint/stats", sprintCtrl.SprintStats)
	pri.GET("/sprint/:idSprint/burndown", sprintCtrl.Burndown)
	pri.GET("/project/:idProject/backlog/stats", sprintCtrl.BacklogStats)
	pri.GET("/project/:idProject/sprint/velocity", sprintCtrl.Velocity)

	pri.GET("/project/:idProject/saved-view", savedViewCtrl.List)
	pri.POST("/project/:idProject/saved-view", savedViewCtrl.Create)
	pri.PATCH("/saved-view/:idSavedView", savedViewCtrl.Edit)
	pri.DELETE("/saved-view/:idSavedView", savedViewCtrl.Delete)

	pri.GET("/report/catalog", reportCtrl.Catalog)
	pri.POST("/report/query", reportCtrl.Query)
	pri.POST("/report/validate", reportCtrl.Validate)
	pri.POST("/report/filter-options", reportCtrl.GetFilterOptions)
	pri.GET("/report", reportCtrl.GetReports)
	pri.POST("/report", reportCtrl.CreateReport)
	pri.GET("/report/:idReport", reportCtrl.GetReport)
	pri.PATCH("/report/:idReport", reportCtrl.EditReport)
	pri.DELETE("/report/:idReport", reportCtrl.DeleteReport)
	pri.GET("/report/:idReport/conversation", agentConversationCtrl.GetReportConversation)

	// Project builder
	pri.POST("/project/:idProject/project-builder/generate", pbCtrl.Generate)
	pri.POST("/project/:idProject/project-builder/accept", pbCtrl.Accept)

	// Issue relations
	pri.GET("/project/:idProject/relation", irc.GetRelationsBulk)
	pri.GET("/project/:idProject/issue/:idIssuePublic/relation", irc.GetRelations)
	pri.GET("/project/:idProject/issue/:idIssuePublic/history", issueHistoryCtrl.GetHistory)
	pri.POST("/project/:idProject/issue/:idIssuePublic/relation", irc.CreateRelation)
	pri.PATCH("/project/:idProject/issue/:idIssuePublic/relation/:idRelation", irc.UpdateRelation)
	pri.DELETE("/project/:idProject/issue/:idIssuePublic/relation/:idRelation", irc.DeleteRelation)
	pri.PUT("/project/:idProject/issue/:idIssuePublic/parent", irc.SetParent)

	// Issue participants
	pri.GET("/project/:idProject/issue/:idIssuePublic/participant", participantCtrl.GetParticipants)
	pri.POST("/project/:idProject/issue/:idIssuePublic/participant", participantCtrl.AddParticipant)
	pri.PATCH("/project/:idProject/issue/:idIssuePublic/participant/notifications", participantCtrl.SetMyNotifications)

	// Split
	pri.POST("/project/:idProject/issue/:idIssuePublic/split", splitCtrl.Preview)
	pri.POST("/project/:idProject/issue/:idIssuePublic/split/accept", splitCtrl.Accept)

	// Quality
	pri.POST("/project/:idProject/quality", qualityCtrl.Preview)
	pri.POST("/project/:idProject/issue/:idIssuePublic/quality", qualityCtrl.Check)
	pri.GET("/project/:idProject/issue/:idIssuePublic/quality", qualityCtrl.GetQuality)

	pri.GET("/state", stateCtrl.GetStates)
	pri.POST("/state", stateCtrl.CreateState)
	pri.PATCH("/state/:idState", stateCtrl.EditState)
	pri.DELETE("/state/:idState/project/:idProject", stateCtrl.DeleteState)
	pri.GET("/state/:idState/project/:idProject/usage", stateCtrl.GetStateUsage)

	pri.GET("/severity", sevCtrl.GetSeverities)
	pri.POST("/severity", sevCtrl.CreateSeverity)
	pri.PATCH("/severity/:idSeverity", sevCtrl.EditSeverity)
	pri.DELETE("/severity/:idSeverity/project/:idProject", sevCtrl.DeleteSeverity)
	pri.GET("/severity/:idSeverity/project/:idProject/usage", sevCtrl.GetSeverityUsage)

	pri.GET("/issue-type", itCtrl.GetIssueTypes)
	pri.POST("/issue-type", itCtrl.CreateIssueType)
	pri.PATCH("/issue-type/:idIssueType", itCtrl.EditIssueType)
	pri.DELETE("/issue-type/:idIssueType/project/:idProject", itCtrl.DeleteIssueType)
	pri.GET("/issue-type/:idIssueType/project/:idProject/usage", itCtrl.GetIssueTypeUsage)

	pri.GET("/tag", tagCtrl.GetTags)
	pri.POST("/tag", tagCtrl.CreateTag)
	pri.PATCH("/tag/:idTag", tagCtrl.EditTag)
	pri.DELETE("/tag/:idTag/project/:idProject", tagCtrl.DeleteTag)

	pri.GET("/project/:idProject/release", releaseCtrl.GetReleases)
	pri.GET("/project/:idProject/release/draft", releaseCtrl.GetDraft)
	pri.POST("/project/:idProject/release", releaseCtrl.CreateRelease)
	pri.GET("/project/:idProject/release/:idRelease", releaseCtrl.GetRelease)
	pri.PUT("/project/:idProject/release/:idRelease", releaseCtrl.UpdateRelease)
	pri.POST("/project/:idProject/release/:idRelease/agent", releaseCtrl.StartAgent)
	pri.POST("/project/:idProject/release/:idRelease/publish", releaseCtrl.PublishRelease)
	pri.PUT("/project/:idProject/release/:idRelease/notes", releaseCtrl.UpdateNotes)
	pri.DELETE("/project/:idProject/release/:idRelease", releaseCtrl.DeleteRelease)

	pri.GET("/custom-field", cfCtrl.GetCustomFields)
	pri.POST("/custom-field", cfCtrl.CreateCustomField)
	pri.PATCH("/custom-field/:idCustomField", cfCtrl.EditCustomField)
	pri.DELETE("/custom-field/:idCustomField/project/:idProject", cfCtrl.DeleteCustomField)
	pri.GET("/custom-field/:idCustomField/project/:idProject/usage", cfCtrl.GetCustomFieldUsage)

	pri.GET("/project/:idProject/wiki/tree", wikiCtrl.GetTree)
	pri.GET("/project/:idProject/wiki/page/:space/:slug", wikiCtrl.GetPage)
	pri.POST("/project/:idProject/wiki/page", wikiCtrl.CreatePage)
	pri.GET("/project/:idProject/wiki/trash", wikiCtrl.GetTrash)
	pri.GET("/project/:idProject/wiki/search", wikiCtrl.Search)
	pri.PUT("/project/:idProject/wiki/home", wikiCtrl.UpdateHome)
	pri.GET("/project/:idProject/wiki/agent/search", wikiAgentCtrl.Search)
	pri.GET("/project/:idProject/wiki/agent/page/:slug", wikiAgentCtrl.GetPage)
	pri.GET("/project/:idProject/wiki/agent/pages", wikiAgentCtrl.GetPages)
	pri.POST("/project/:idProject/wiki/agent/page", wikiAgentCtrl.UpsertPage)
	pri.POST("/project/:idProject/wiki/agent/proposal", wikiProposalCtrl.Suggest)
	pri.GET("/project/:idProject/wiki/agent/proposal", wikiProposalCtrl.GetRunProposals)
	pri.GET("/project/:idProject/wiki/proposal", wikiProposalCtrl.GetOpenProposals)
	pri.GET("/wiki/proposal/:idProposal", wikiProposalCtrl.GetProposal)
	pri.POST("/wiki/proposal/:idProposal/accept", wikiProposalCtrl.Accept)
	pri.POST("/wiki/proposal/:idProposal/reject", wikiProposalCtrl.Reject)
	pri.PUT("/wiki/page/:idPage", wikiCtrl.SavePage)
	pri.POST("/wiki/page/:idPage/merge-preview", wikiCtrl.MergePreview)
	pri.PUT("/wiki/page/:idPage/position", wikiCtrl.MovePage)
	pri.DELETE("/wiki/page/:idPage", wikiCtrl.TrashPage)
	pri.POST("/wiki/page/:idPage/restore", wikiCtrl.RestorePage)
	pri.DELETE("/wiki/page/:idPage/purge", wikiCtrl.PurgePage)
	pri.GET("/wiki/page/:idPage/version", wikiCtrl.GetVersions)
	pri.GET("/wiki/page/:idPage/version/:versionNo", wikiCtrl.GetVersion)
	pri.POST("/wiki/page/:idPage/revert/:versionNo", wikiCtrl.RevertPage)
	pri.GET("/wiki/page/:idPage/diff", wikiCtrl.GetDiff)
	pri.GET("/wiki/page/:idPage/issues", wikiCtrl.GetPageIssues)
	pri.GET("/project/:idProject/wiki/backlinks/:idPage", wikiCtrl.GetPageBacklinks)
	pri.GET("/wiki/page/:idPage/draft", wikiCtrl.GetDraft)
	pri.PUT("/wiki/page/:idPage/draft", wikiCtrl.SaveDraft)
	pri.DELETE("/wiki/page/:idPage/draft", wikiCtrl.DeleteDraft)
	pri.PUT("/wiki/page/:idPage/editing", wikiCtrl.Heartbeat)
	pri.DELETE("/wiki/page/:idPage/editing", wikiCtrl.Heartbeat)
	pri.GET("/issue/:idIssue/wiki", wikiCtrl.GetIssueLinks)
	pri.POST("/issue/:idIssue/wiki", wikiCtrl.AddIssueLink)
	pri.DELETE("/issue/:idIssue/wiki/:idPage", wikiCtrl.RemoveIssueLink)
	pri.GET("/issue/:idIssue/wiki-proposal", wikiProposalCtrl.GetIssueProposals)

	pri.GET("/tracker", trackerCtrl.GetTracker)
	pri.POST("/tracker", trackerCtrl.CreateTracker)
	pri.PATCH("/tracker/:idTracker/submit", trackerCtrl.SubmitTracker)
	pri.PATCH("/tracker/:idTracker/pause", trackerCtrl.PauseTracker)
	pri.PATCH("/tracker/:idTracker/resume", trackerCtrl.ResumeTracker)
	pri.DELETE("/tracker/:idTracker", trackerCtrl.DeleteTracker)

	pri.GET("/track", trackerCtrl.GetTracks)
	pri.POST("/track", trackerCtrl.CreateTrack)
	pri.PATCH("/track/:idTrack", trackerCtrl.EditTrack)
	pri.DELETE("/track/:idTrack", trackerCtrl.DeleteTrack)

	pri.GET("/pin", pinCtrl.GetPins)
	pri.POST("/pin", pinCtrl.CreatePin)
	pri.DELETE("/pin/:idPin", pinCtrl.DeletePin)
	pri.GET("/pin/destination-type", pinCtrl.GetPinDestinationTypes)

	// My Issues
	pri.GET("/my-issues", myIssuesCtrl.GetMyIssues)
	pri.GET("/issue-link/search", issueLinkCtrl.Search)
	pri.POST("/issue-link/info", issueLinkCtrl.Info)

	// Git integration CRUD
	pri.GET("/project/:idProject/git-integration", gitIntCtrl.List)
	pri.POST("/project/:idProject/git-integration", gitIntCtrl.Create)
	pri.POST("/project/:idProject/git-integration/check", gitIntCtrl.Check)
	pri.GET("/project/:idProject/git-integration/:idGitIntegration", gitIntCtrl.Get)
	pri.PUT("/project/:idProject/git-integration/:idGitIntegration", gitIntCtrl.Update)
	pri.DELETE("/project/:idProject/git-integration/:idGitIntegration", gitIntCtrl.Delete)

	// MR diff, file content & status (read-only, cached)
	pri.GET("/project/:idProject/git-integration/:idGitIntegration/mr/:mrId/diff", gitIntCtrl.GetDiff)
	pri.GET("/project/:idProject/git-integration/:idGitIntegration/mr/:mrId/file-content", gitIntCtrl.GetFileContent)
	pri.GET("/project/:idProject/git-integration/:idGitIntegration/mr/:mrId/status", gitIntCtrl.GetStatus)

	// WebSocket
	pri.GET("/ws", wsCtrl.Connect)

	// Notifications
	pri.GET("/notification", notifCtrl.List)
	pri.POST("/notification/read", notifCtrl.MarkAllRead)
	pri.PUT("/notification/:id/read", notifCtrl.MarkRead)
	pri.DELETE("/notification/:id", notifCtrl.Delete)

	// Agent runs (user-facing)
	pri.GET("/agent/run/:idRun", agentRunCtrl.GetRun)
	human.POST("/agent/run/:idRun/approve", agentRunCtrl.Approve)
	human.POST("/agent/run/:idRun/cancel", agentRunCtrl.Cancel)
	human.POST("/agent/run/:idRun/continue", agentRunCtrl.Continue)
	human.POST("/agent/run/:idRun/feedback", agentRunCtrl.SendFeedback)
	human.POST("/agent/run/:idRun/restart", agentRunCtrl.Restart)
	pri.GET("/agent/run/:idRun/stats", agentRunCtrl.Stats)
	pri.GET("/agent/run/:idRun/thinking", agentThinkingCtrl.Get)
	pri.GET("/agent/conversation/:id/thinking", agentThinkingCtrl.GetChatTurn) // owner only, ?idTask= one turn
	// Agent chat: every route is the owner's and none is open to a run token.
	pri.GET("/agent/conversation", agentConversationCtrl.GetConversations)
	pri.POST("/agent/conversation", agentConversationCtrl.CreateConversation)
	pri.GET("/agent/conversation/agents", agentConversationCtrl.GetAgents)
	pri.GET("/agent/conversation/unread-count", agentConversationCtrl.GetUnreadCount)
	pri.GET("/agent/conversation/:id", agentConversationCtrl.GetConversation)
	pri.DELETE("/agent/conversation/:id", agentConversationCtrl.DeleteConversation)
	pri.GET("/agent/conversation/:id/message", agentConversationCtrl.GetMessages)
	pri.POST("/agent/conversation/:id/message", agentConversationCtrl.CreateMessage)
	pri.POST("/agent/conversation/:id/project", agentConversationCtrl.AddProject)
	pri.DELETE("/agent/conversation/:id/project/:idProject", agentConversationCtrl.RemoveProject)
	pri.POST("/agent/conversation/:id/read", agentConversationCtrl.SetRead)
	pri.PUT("/agent/conversation/:id/pin", agentConversationCtrl.SetPinned)
	pri.PUT("/agent/conversation/:id/settings", agentConversationCtrl.UpdateSettings)
	pri.POST("/agent/conversation/:id/task-draft", agentConversationCtrl.CreateTaskDraft)
	pri.POST("/agent/conversation/:id/retry", agentConversationCtrl.Retry)
	pri.POST("/agent/conversation/:id/stop", agentConversationCtrl.Stop)
	pri.POST("/agent/conversation/:id/draft/settle", agentConversationCtrl.SettleDraft)
	pri.GET("/agent/run/:idRun/stage-plan", agentRunCtrl.GetStagePlan)
	pri.GET("/agent/run/:idRun/wiki-read", wikiAgentCtrl.GetRunReads)
	human.PATCH("/agent/run/:idRun/stage-plan", agentRunCtrl.PatchStagePlanEntry)
	human.PATCH("/agent/run/:idRun/workflow", agentRunCtrl.PatchWorkflow)
	pri.GET("/project/:idProject/agent/runs", agentRunCtrl.GetRunsByProject)
	pri.GET("/project/:idProject/issue/:idIssuePublic/agent/run", agentRunCtrl.GetRunByIssue)

	// Gateway-facing callbacks. These share the ordinary authenticated group —
	// middleware.Auth accepts user session tokens and agent API keys alike — so each handler
	// authorizes itself against the run's own agent (agent.TaskService).
	// Do not add a callback here without that check.
	pri.POST("/agent/task/:idTask/complete", agentRunCtrl.CompleteStage)
	pri.POST("/agent/task/:idTask/heartbeat", agentRunCtrl.TaskHeartbeat)
	pri.POST("/agent/task/:idTask/stats", agentRunCtrl.TaskStats)
	pri.POST("/agent/task/:idTask/thinking", agentThinkingCtrl.Create)
	pri.POST("/agent/gateway/recovered", agentRunCtrl.GatewayRecovered)
	pri.POST("/agent/gateway/thinking", agentRunCtrl.GatewayModelThinking)

	// Workflow event→state map (project owner only)
	pri.GET("/project/:idProject/workflow-event-state-map", workflowEventMapCtrl.GetMappings)
	pri.PUT("/project/:idProject/workflow-event-state-map", workflowEventMapCtrl.ReplaceMappings)
	human.POST("/project/:idProject/issue/:idIssuePublic/assign-agent", issueCtrl.AssignAgent)
	pri.GET("/project/:idProject/skills", projectSkillCtrl.Get)
	pri.PUT("/project/:idProject/skills", projectSkillCtrl.Replace)
	pri.GET("/project/:idProject/agents/overview", agentOverviewCtrl.Get)
	pri.GET("/agent/fleet", agentFleetCtrl.Get)
	pri.GET("/agent/activity", agentActivityCtrl.GetAgentActivity)

	extend(RouteGroups{Engine: engine, Public: pub, Private: pri, Admin: admin})

	// In production the Go binary serves the Angular build itself (single
	// container, no nginx). Gated by SERVE_STATIC so dev — which serves the
	// frontend via `ng serve` — is unaffected.
	if viper.GetBool("SERVE_STATIC") {
		registerStaticServing(engine, viper.GetString("STATIC_DIR"))
	}

	return &Router{engine: engine}
}
