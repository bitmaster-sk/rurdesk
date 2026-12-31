package errs

import (
	"errors"
	"net/http"
)

// Error is a typed application error carrying a code, message, i18n translate key,
// and HTTP status so controllers can respond consistently.
type Error struct {
	Code         string `json:"code"`
	Message      string `json:"message"`
	TranslateKey string `json:"translateKey,omitempty"`
	// Details lists every mistake of a rejected document, each with its place in it.
	Details []Detail `json:"details,omitempty"`
	status  int
}

type Detail struct {
	Path    string `json:"path"`
	Message string `json:"message"`
}

func (e *Error) Error() string { return e.Message }

func (e *Error) HttpStatus() int { return e.status }

// WithTranslateKey returns a copy of the error with the given translate key set.
// Use this to attach a dynamic key without mutating the shared sentinel.
func (e *Error) WithTranslateKey(key string) *Error {
	cp := *e
	cp.TranslateKey = key
	return &cp
}

func (e *Error) WithMessage(message string) *Error {
	cp := *e
	cp.Message = message
	return &cp
}

func (e *Error) WithDetails(details []Detail) *Error {
	cp := *e
	cp.Details = details
	return &cp
}

func newErr(code, message, translateKey string, status int) *Error {
	return &Error{Code: code, Message: message, TranslateKey: translateKey, status: status}
}

// NewErr creates a new application error with StatusUnprocessableEntity by default.
// Use for domain-level errors that don't fit existing sentinels.
func NewErr(code, message, translateKey string) *Error {
	return newErr(code, message, translateKey, http.StatusUnprocessableEntity)
}

func NewErrWithStatus(code, message, translateKey string, status int) *Error {
	return newErr(code, message, translateKey, status)
}

var (
	// ── Generic HTTP sentinels ──────────────────────────────────────────────

	ErrBadRequest      = newErr("BAD_REQUEST", "bad request", "error.bad_request", http.StatusBadRequest)
	ErrValidation      = newErr("VALIDATION_FAILED", "request validation failed", "error.validation", http.StatusBadRequest)
	ErrUnauthorized    = newErr("UNAUTHORIZED", "unauthorized", "error.unauthorized", http.StatusUnauthorized)
	ErrForbidden       = newErr("FORBIDDEN", "forbidden", "error.forbidden", http.StatusForbidden)
	ErrNotFound        = newErr("NOT_FOUND", "not found", "error.not_found", http.StatusNotFound)
	ErrInternal        = newErr("INTERNAL_ERROR", "internal server error", "error.internal", http.StatusInternalServerError)
	ErrConflict        = newErr("CONFLICT", "conflict", "error.conflict", http.StatusConflict)
	ErrLicenseRequired = newErr("LICENSE_REQUIRED", "this feature needs a valid license", "error.license_required", http.StatusForbidden)

	// ── Workflow / state / severity / issue-type ────────────────────────────

	ErrStateInUse         = newErr("STATE_IN_USE", "state is still in use (issues, project default or agent phases); pass migrateTo=<id> or migrateTo=null", "error.state_in_use", http.StatusConflict)
	ErrSeverityInUse      = newErr("SEVERITY_IN_USE", "severity is still in use (issues or project default); pass migrateTo=<id> or migrateTo=null", "error.severity_in_use", http.StatusConflict)
	ErrIssueTypeInUse     = newErr("ISSUE_TYPE_IN_USE", "issue type is still in use (issues or project default); pass migrateTo=<id> or migrateTo=null", "error.issue_type_in_use", http.StatusConflict)
	ErrIssueTypeProtected = newErr("ISSUE_TYPE_PROTECTED", "issue type is protected and cannot be deleted", "error.issue_type_protected", http.StatusConflict)

	ErrTagNameExists = newErr("TAG_NAME_EXISTS", "a tag with this name already exists in the project", "error.tag_name_exists", http.StatusConflict)

	ErrInvalidStateMigrationTarget     = newErr("INVALID_MIGRATION_TARGET", "migration target must be a different state of the same project", "error.invalid_state_migration_target", http.StatusUnprocessableEntity)
	ErrInvalidSeverityMigrationTarget  = newErr("INVALID_MIGRATION_TARGET", "migration target must be a different severity of the same project", "error.invalid_severity_migration_target", http.StatusUnprocessableEntity)
	ErrInvalidIssueTypeMigrationTarget = newErr("INVALID_MIGRATION_TARGET", "migration target must be a different issue type of the same project", "error.invalid_issue_type_migration_target", http.StatusUnprocessableEntity)

	// ── Custom fields ───────────────────────────────────────────────────────

	ErrCustomFieldInUse                        = newErr("CUSTOM_FIELD_IN_USE", "custom field still has values; pass deleteValues=true to remove them", "error.custom_field_in_use", http.StatusConflict)
	ErrCustomFieldOptionInUse                  = newErr("CUSTOM_FIELD_OPTION_IN_USE", "option still has values; pass migrateOptionTo=<id> or deleteOptionValues=true", "error.custom_field_option_in_use", http.StatusConflict)
	ErrCustomFieldArchived                     = newErr("CUSTOM_FIELD_ARCHIVED", "cannot write to an archived custom field", "error.custom_field_archived", http.StatusBadRequest)
	ErrCustomFieldUnknownKey                   = newErr("CUSTOM_FIELD_UNKNOWN_KEY", "unknown custom field key for this project", "error.custom_field_unknown_key", http.StatusBadRequest)
	ErrCustomFieldValueType                    = newErr("CUSTOM_FIELD_VALUE_TYPE", "value does not match the field type", "error.custom_field_value_type", http.StatusBadRequest)
	ErrCustomFieldRequired                     = newErr("CUSTOM_FIELD_REQUIRED", "required custom field cannot be cleared", "error.custom_field_required", http.StatusBadRequest)
	ErrCustomFieldImmutable                    = newErr("CUSTOM_FIELD_IMMUTABLE", "custom field key and type cannot be changed; create a new field instead", "error.custom_field_immutable", http.StatusBadRequest)
	ErrCustomFieldKeyExists                    = newErr("CUSTOM_FIELD_KEY_EXISTS", "a custom field with this key already exists in the project", "error.custom_field_key_exists", http.StatusConflict)
	ErrWikiSlugTaken                           = newErr("WIKI_SLUG_TAKEN", "a wiki page with this slug already exists in the space", "error.wiki_slug_taken", http.StatusConflict)
	ErrWikiTokenLimit                          = newErr("WIKI_TOKEN_LIMIT", "always-read wiki pages would exceed the token limit", "error.wiki_token_limit", http.StatusUnprocessableEntity)
	ErrWikiInvalidParent                       = newErr("WIKI_INVALID_PARENT", "the parent page must be a live page of the same space and not the page itself or its descendant", "error.wiki_invalid_parent", http.StatusUnprocessableEntity)
	ErrWikiInvalidTitle                        = newErr("WIKI_INVALID_TITLE", "the page title must contain at least one letter or digit", "error.wiki_invalid_title", http.StatusBadRequest)
	ErrWikiProposalNotReady                    = newErr("WIKI_PROPOSAL_NOT_READY", "the wiki proposal can be accepted only after the pull request of its run is merged", "error.wiki_proposal_not_ready", http.StatusConflict)
	ErrWikiProposalDecided                     = newErr("WIKI_PROPOSAL_DECIDED", "the wiki proposal was already accepted or rejected", "error.wiki_proposal_decided", http.StatusConflict)
	ErrWikiProposalPageGone                    = newErr("WIKI_PROPOSAL_PAGE_GONE", "the page this proposal targets no longer exists", "error.wiki_proposal_page_gone", http.StatusConflict)
	ErrWikiProposalParentGone                  = newErr("WIKI_PROPOSAL_PARENT_GONE", "the parent page this proposal places the page under no longer exists", "error.wiki_proposal_parent_gone", http.StatusConflict)
	ErrInvalidCustomFieldOptionMigrationTarget = newErr("INVALID_MIGRATION_TARGET", "migration target must be a different option of the same field", "error.invalid_custom_field_option_migration_target", http.StatusUnprocessableEntity)

	// ── Issue relations ────────────────────────────────────────────────────

	ErrCycle           = newErr("CYCLE", "relation would create a cycle", "error.relation_cycle", http.StatusUnprocessableEntity)
	ErrSummaryComputed = newErr("SUMMARY_COMPUTED", "dates and estimate of a summary task are computed from its subtasks", "error.summary_computed", http.StatusUnprocessableEntity)
	ErrInvalidWithin   = newErr("INVALID_WITHIN", `createAtWithin/updateAtWithin must be a positive duration, e.g. "30d", "2h" or "1d8h6m"`, "error.invalid_within", http.StatusUnprocessableEntity)

	// ── AI / rate limiting ──────────────────────────────────────────────────

	ErrAiUnavailable     = newErr("AI_UNAVAILABLE", "AI service unavailable", "error.ai_unavailable", http.StatusServiceUnavailable)
	ErrAiNotConfigured   = newErr("AI_NOT_CONFIGURED", "no AI model configured", "error.ai_not_configured", http.StatusServiceUnavailable)
	ErrAiInvalidResponse = newErr("AI_INVALID_RESPONSE", "AI returned an invalid response", "error.ai_invalid_response", http.StatusUnprocessableEntity)
	ErrRateLimited       = newErr("RATE_LIMITED", "too many requests", "error.rate_limited", http.StatusTooManyRequests)

	// ── Sprint ─────────────────────────────────────────────────────────────

	ErrSprintWindow = newErr("SPRINT_WINDOW", "sprint must end after it starts", "error.sprint_window", http.StatusUnprocessableEntity)
	ErrSprintClosed = newErr("SPRINT_CLOSED", "sprint is already closed", "error.sprint_closed", http.StatusConflict)

	// ── Skill ──────────────────────────────────────────────────────────────

	ErrSkillNotFound   = newErr("SKILL_NOT_FOUND", "skill not found", "error.skill_not_found", http.StatusNotFound)
	ErrSkillNameTaken  = newErr("SKILL_NAME_TAKEN", "a skill with this name already exists", "error.skill_name_taken", http.StatusConflict)
	ErrSkillBuiltin    = newErr("SKILL_BUILTIN", "builtin skills cannot be deleted", "error.skill_builtin", http.StatusConflict)
	ErrSkillNotBuiltin = newErr("SKILL_NOT_BUILTIN", "custom skills have no shipped original to restore", "error.skill_not_builtin", http.StatusConflict)
	ErrStageDispatched = newErr("STAGE_DISPATCHED", "stage already started; its settings can no longer be changed", "error.stage_dispatched", http.StatusConflict)
	ErrUnknownSkill    = newErr("UNKNOWN_SKILL", "the request references a skill that does not exist", "error.unknown_skill", http.StatusBadRequest)
	ErrStageNotInPlan  = newErr("STAGE_NOT_IN_PLAN", "stage is not in the run's stage plan", "error.stage_not_in_plan", http.StatusBadRequest)
	ErrWorkflowLocked  = newErr("WORKFLOW_LOCKED", "design, plan or implementation already started; the workflow length can no longer be changed", "error.workflow_locked", http.StatusConflict)

	// ── Roles / users ──────────────────────────────────────────────────────

	ErrLastOwner     = newErr("LAST_OWNER", "cannot remove last project owner", "error.last_owner", http.StatusUnprocessableEntity)
	ErrInvalidRole   = newErr("INVALID_ROLE", "invalid role value: must be viewer, member, or owner", "error.invalid_role", http.StatusUnprocessableEntity)
	ErrAgentOwner    = newErr("AGENT_OWNER", "agent users cannot be assigned the owner role", "error.agent_owner", http.StatusUnprocessableEntity)
	ErrLastAdmin     = newErr("LAST_ADMIN", "cannot remove the last instance admin", "error.last_admin", http.StatusUnprocessableEntity)
	ErrAgentAdmin    = newErr("AGENT_ADMIN", "agent users cannot be admins", "error.agent_admin", http.StatusUnprocessableEntity)
	ErrAgentActivity = newErr("USER_HAS_AGENT_ACTIVITY", "user has agent history and cannot be deleted", "error.user_has_agent_activity", http.StatusUnprocessableEntity)

	ErrAuthoredContent      = newErr("USER_HAS_AUTHORED_CONTENT", "user authored issues and cannot be deleted", "error.user_has_authored_content", http.StatusUnprocessableEntity)
	ErrSelfDisable          = newErr("SELF_DISABLE", "you cannot disable your own account", "error.self_disable", http.StatusUnprocessableEntity)
	ErrAgentPassword        = newErr("AGENT_PASSWORD", "agents sign in with API keys, not passwords", "error.agent_password", http.StatusUnprocessableEntity)
	ErrBreakGlassNotAllowed = newErr("BREAK_GLASS_NOT_ALLOWED", "only an active admin with a password and no SSO identity can be a break-glass account", "error.break_glass_not_allowed", http.StatusUnprocessableEntity)
	ErrUserDisabled         = newErr("USER_DISABLED", "this account is disabled", "error.user_disabled", http.StatusUnprocessableEntity)
	ErrRegistrationClosed   = newErr("REGISTRATION_CLOSED", "public registration is closed; ask an admin to create your account", "error.registration_closed", http.StatusUnprocessableEntity)
	ErrMissingCredentials   = newErr("MISSING_CREDENTIALS", "email and password are required for human users", "error.missing_credentials", http.StatusBadRequest)

	// ── API keys ───────────────────────────────────────────────────────────

	ErrNotAnAgent         = newErr("NOT_AN_AGENT", "API keys can only be managed for agent users", "error.not_an_agent", http.StatusUnprocessableEntity)
	ErrApiKeyExists       = newErr("API_KEY_EXISTS", "agent already has an API key", "error.api_key_exists", http.StatusUnprocessableEntity)
	ErrApiKeyLimitReached = newErr("API_KEY_LIMIT_REACHED", "user api key limit reached", "error.api_key_limit_reached", http.StatusUnprocessableEntity)
	ErrApiKeySelfManage   = newErr("API_KEY_SELF_MANAGE", "api keys cannot be managed with an api key", "error.api_key_self_manage", http.StatusUnprocessableEntity)

	// ── Git integration ────────────────────────────────────────────────────

	ErrGitIntegrationNotFound     = newErr("GIT_INTEGRATION_NOT_FOUND", "git integration not found", "error.git_integration_not_found", http.StatusNotFound)
	ErrGitIntegrationDuplicate    = newErr("GIT_INTEGRATION_DUPLICATE", "an integration for this repository already exists", "error.git_integration_duplicate", http.StatusConflict)
	ErrGitIntegrationLimitReached = newErr("GIT_INTEGRATION_LIMIT_REACHED", "a project can have only one git integration", "error.git_integration_limit_reached", http.StatusConflict)
	ErrGitHostUnavailable         = newErr("GIT_HOST_UNAVAILABLE", "git host API is unavailable", "error.git_host_unavailable", http.StatusServiceUnavailable)
	ErrInvalidMrLink              = newErr("INVALID_MR_LINK", "idGitIntegration and mrId must both be set or both be null", "error.invalid_mr_link", http.StatusUnprocessableEntity)
	ErrAgentNoGateway             = newErr("AGENT_NO_GATEWAY", "agent user has no configured gateway", "error.agent_no_gateway", http.StatusUnprocessableEntity)
	ErrBulkAgentAssignment        = newErr("BULK_AGENT_ASSIGNMENT", "agents cannot be assigned in a bulk edit", "error.bulk_agent_assignment", http.StatusUnprocessableEntity)
	ErrAgentModelNotOffered       = newErr("AGENT_MODEL_NOT_OFFERED", "the agent's gateway does not offer this model", "error.agent_model_not_offered", http.StatusBadRequest)
	ErrGatewayExists              = newErr("GATEWAY_EXISTS", "agent already has a gateway", "error.gateway_exists", http.StatusConflict)

	// ── Agent conversations ────────────────────────────────────────────────

	ErrAgentConversationLocked       = newErr("AGENT_CONVERSATION_LOCKED", "the main project cannot change after the first message", "error.agent_conversation_locked", http.StatusConflict)
	ErrAgentConversationReportExists = newErr("AGENT_CONVERSATION_REPORT_EXISTS", "you already have a conversation about this report", "error.agent_conversation_report_exists", http.StatusConflict)
	ErrAgentConversationNoAccess     = newErr("AGENT_CONVERSATION_NO_ACCESS", "you no longer have access to this project", "error.agent_conversation_no_access", http.StatusForbidden)
	ErrAgentNotInProject             = newErr("AGENT_NOT_IN_PROJECT", "both you and the agent must be members of the project", "error.agent_not_in_project", http.StatusUnprocessableEntity)
	ErrAgentConversationMainRequired = newErr("AGENT_CONVERSATION_MAIN_REQUIRED", "choose a main project before continuing the conversation", "error.agent_conversation_main_required", http.StatusUnprocessableEntity)
	ErrAgentConversationNotRetryable = newErr("AGENT_CONVERSATION_NOT_RETRYABLE", "the conversation has no failed turn to retry", "error.agent_conversation_not_retryable", http.StatusConflict)
	ErrAgentConversationBusy         = newErr("AGENT_CONVERSATION_BUSY", "the agent is answering; change the settings when it is done", "error.agent_conversation_busy", http.StatusConflict)
	ErrAgentConversationDraftPending = newErr("AGENT_CONVERSATION_DRAFT_PENDING", "a task draft is already being prepared", "error.agent_conversation_draft_pending", http.StatusConflict)
	ErrAgentConversationNotAnswering = newErr("AGENT_CONVERSATION_NOT_ANSWERING", "the agent is no longer answering this turn", "error.agent_conversation_not_answering", http.StatusConflict)
	ErrAgentEffortUnknown            = newErr("AGENT_EFFORT_UNKNOWN", "unknown thinking effort", "error.agent_effort_unknown", http.StatusUnprocessableEntity)
	ErrAgentChatModelNotOffered      = newErr("AGENT_MODEL_NOT_OFFERED", "the agent's gateway does not offer this model", "error.agent_model_not_offered", http.StatusUnprocessableEntity)

	// ── Project scoping ────────────────────────────────────────────────────

	ErrStateNotInProject     = newErr("STATE_NOT_IN_PROJECT", "state does not belong to this project", "error.state_not_in_project", http.StatusUnprocessableEntity)
	ErrSeverityNotInProject  = newErr("SEVERITY_NOT_IN_PROJECT", "severity does not belong to this project", "error.severity_not_in_project", http.StatusUnprocessableEntity)
	ErrIssueTypeNotInProject = newErr("ISSUE_TYPE_NOT_IN_PROJECT", "issue type does not belong to this project", "error.issue_type_not_in_project", http.StatusUnprocessableEntity)
	ErrTagNotInProject       = newErr("TAG_NOT_IN_PROJECT", "tag does not belong to this project", "error.tag_not_in_project", http.StatusUnprocessableEntity)
	ErrReleaseNameTaken      = newErr("RELEASE_NAME_TAKEN", "a release or tag with this name already exists in the project", "error.release_name_taken", http.StatusConflict)
	ErrReleaseNotesPending   = newErr("RELEASE_NOTES_PENDING", "an agent is still writing the release notes", "error.release_notes_pending", http.StatusConflict)
	ErrReleaseDraftExists    = newErr("RELEASE_DRAFT_EXISTS", "this tag already has a release draft", "error.release_draft_exists", http.StatusConflict)
	ErrReleaseNotDraft       = newErr("RELEASE_NOT_DRAFT", "the release is already out", "error.release_not_draft", http.StatusConflict)
	ErrReleaseNameIsTag      = newErr("RELEASE_NAME_IS_TAG", "the version name must differ from the tag name to create the tag again", "error.release_name_is_tag", http.StatusConflict)

	// ── Saved views ────────────────────────────────────────────────────────

	ErrSavedViewConfigTooLarge = newErr("SAVED_VIEW_CONFIG_TOO_LARGE", "saved view config exceeds 8KB", "error.saved_view_config_too_large", http.StatusUnprocessableEntity)
	ErrSavedViewConfigInvalid  = newErr("SAVED_VIEW_CONFIG_INVALID", "saved view config is not a JSON object", "error.saved_view_config_invalid", http.StatusUnprocessableEntity)
	ErrSavedViewBadSort        = newErr("SAVED_VIEW_BAD_SORT", "saved view config has an unknown orderColumn", "error.saved_view_bad_sort", http.StatusUnprocessableEntity)
	ErrSavedViewLimit          = newErr("SAVED_VIEW_LIMIT", "too many saved views in this project", "error.saved_view_limit", http.StatusUnprocessableEntity)

	// ── Reports ────────────────────────────────────────────────────────────

	ErrReportDefinitionInvalid  = newErr("REPORT_DEFINITION_INVALID", "the report is invalid", "error.report_definition_invalid", http.StatusBadRequest)
	ErrReportTimezoneInvalid    = newErr("REPORT_TIMEZONE_INVALID", "tz must be an IANA time zone name", "error.report_timezone_invalid", http.StatusBadRequest)
	ErrReportTooLarge           = newErr("REPORT_TOO_LARGE", "the report request exceeds 64 kB", "error.report_too_large", http.StatusRequestEntityTooLarge)
	ErrReportVersionUnsupported = newErr("REPORT_VERSION_UNSUPPORTED", "this version of the report definition is not supported", "error.report_version_unsupported", http.StatusUnprocessableEntity)
	ErrReportBusy               = newErr("REPORT_BUSY", "too many reports are being computed; try again in a moment", "error.report_busy", http.StatusServiceUnavailable)
	ErrReportChanged            = newErr("REPORT_CHANGED", "the report has changed since it was loaded", "error.report_changed", http.StatusConflict)
	ErrReportLimit              = newErr("REPORT_LIMIT", "too many reports in this project", "error.report_limit", http.StatusUnprocessableEntity)

	// ── Agent run lifecycle ────────────────────────────────────────────────

	ErrRunNotAwaitingApproval = newErr("RUN_NOT_AWAITING_APPROVAL", "run is not awaiting approval", "error.run_not_awaiting_approval", http.StatusUnprocessableEntity)
	ErrPhaseMismatch          = newErr("PHASE_MISMATCH", "phase mismatch", "error.phase_mismatch", http.StatusUnprocessableEntity)
	ErrRunTerminal            = newErr("RUN_TERMINAL", "run is already in a terminal phase", "error.run_terminal", http.StatusUnprocessableEntity)
	ErrRunContinueInvalid     = newErr("RUN_CONTINUE_INVALID", "continue only valid on failed or cancelled runs", "error.run_continue_invalid", http.StatusUnprocessableEntity)
	ErrNoStageToContinue      = newErr("NO_STAGE_TO_CONTINUE", "no stage to continue", "error.no_stage_to_continue", http.StatusUnprocessableEntity)
	ErrRunNotAwaitingFeedback = newErr("RUN_NOT_AWAITING_FEEDBACK", "the run is not waiting for feedback", "error.run_not_awaiting_feedback", http.StatusConflict)
	ErrRunParked              = newErr("RUN_PARKED", "the issue is not assigned to the run's agent; assign the agent first", "error.run_parked", http.StatusConflict)
	ErrNoNewFeedback          = newErr("NO_NEW_FEEDBACK", "there are no new comments to send to the agent", "error.no_new_feedback", http.StatusUnprocessableEntity)
	ErrRunHasPr               = newErr("RUN_HAS_PR", "cannot restart a run that already has a pull request; continue or close it instead", "error.run_has_pr", http.StatusConflict)
	ErrTaskNotFound           = newErr("TASK_NOT_FOUND", "task not found", "error.task_not_found", http.StatusUnprocessableEntity)
	ErrTaskNotRunningByAgent  = newErr("TASK_NOT_RUNNING_BY_AGENT", "agent task is not being executed by an agent", "error.task_not_running_by_agent", http.StatusConflict)
	// The message is for the agent: it is all an agent sees of a refused MCP call.
	ErrRunTokenInvalid        = newErr("RUN_TOKEN_INVALID", "this run token no longer works, the stage attempt has ended or the agent lost its access; stop now", "error.run_token_invalid", http.StatusUnauthorized)
	ErrImplementationNoBranch = newErr("IMPLEMENTATION_NO_BRANCH", "implementation output_submitted needs branch_name until the run has a pull request; push your work and pass the branch you pushed to", "error.implementation_no_branch", http.StatusConflict)

	// ── Issue / message conflicts ──────────────────────────────────────────

	ErrIssueHasActiveRun       = newErr("ISSUE_HAS_ACTIVE_RUN", "issue already has an active run", "error.issue_has_active_run", http.StatusConflict)
	ErrAgentPostWhileRunPaused = newErr("AGENT_POST_WHILE_RUN_PAUSED", "agent cannot post while run is paused", "error.agent_post_while_run_paused", http.StatusUnprocessableEntity)

	// ── Attachments ────────────────────────────────────────────────────────

	ErrAttachmentTooLarge       = newErr("ATTACHMENT_TOO_LARGE", "attachment exceeds the maximum upload size", "error.attachment_too_large", http.StatusRequestEntityTooLarge)
	ErrAttachmentTypeNotAllowed = newErr("ATTACHMENT_TYPE_NOT_ALLOWED", "this file type cannot be attached", "error.attachment_type_not_allowed", http.StatusUnsupportedMediaType)
	ErrContentLengthRequired    = newErr("CONTENT_LENGTH_REQUIRED", "the upload must send Content-Length", "error.content_length_required", http.StatusLengthRequired)
	ErrAttachmentLinkInvalid    = newErr("ATTACHMENT_LINK_INVALID", "the text links an attachment that does not belong here", "error.attachment_link_invalid", http.StatusUnprocessableEntity)

	// ── Project builder ────────────────────────────────────────────────────

	ErrInvalidProjectBuilderRefs = newErr("INVALID_PROJECT_BUILDER_REFS", "invalid cross-references in project builder payload", "error.invalid_project_builder_refs", http.StatusUnprocessableEntity)

	// ── PlantUML ─────────────────────────────────────────────────────────────

	ErrPlantUmlDisabled    = newErr("PLANTUML_DISABLED", "no plantuml server configured", "error.plantuml_disabled", http.StatusNotFound)
	ErrPlantUmlSyntax      = newErr("PLANTUML_SYNTAX", "the plantuml diagram source is invalid", "error.plantuml_syntax", http.StatusUnprocessableEntity)
	ErrPlantUmlUnavailable = newErr("PLANTUML_UNAVAILABLE", "plantuml server is unavailable", "error.plantuml_unavailable", http.StatusBadGateway)

	ErrPlantUmlSourceTooLarge = newErr("PLANTUML_SOURCE_TOO_LARGE", "the plantuml diagram source is too large", "error.plantuml_source_too_large", http.StatusRequestEntityTooLarge)
)

// As reports whether err is (or wraps) an *Error, storing it in target. It
// delegates to errors.As so a sentinel stays matchable after being wrapped with %w.
func As(err error, target **Error) bool {
	return errors.As(err, target)
}

// FromStatus returns the sentinel *Error for a bare HTTP status, so a handler that
// set only a status (no typed error) still yields a translatable body. Unmapped
// statuses fall back to ErrInternal.
func FromStatus(status int) *Error {
	switch status {
	case http.StatusBadRequest:
		return ErrBadRequest
	case http.StatusUnauthorized:
		return ErrUnauthorized
	case http.StatusForbidden:
		return ErrForbidden
	case http.StatusNotFound:
		return ErrNotFound
	case http.StatusConflict:
		return ErrConflict
	case http.StatusTooManyRequests:
		return ErrRateLimited
	case http.StatusServiceUnavailable:
		return ErrAiUnavailable
	default:
		return ErrInternal
	}
}
