package middleware

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/gin-gonic/gin"
)

// The routes below bound a run token without the agent's own access, i.e. the token of a conversation turn.

// runTokenProjectRoute roots the per-project routes, whose project role checks the run scope
// restricts to the run's projects.
const runTokenProjectRoute = "/api/private/project/:idProject"

// runTokenCompleteRoute is the only write a run token makes: completing its task.
const runTokenCompleteRoute = "/api/private/agent/task/:idTask/complete"

// runTokenWebsocketRoute is refused to every run token: an open socket would outlive it.
const runTokenWebsocketRoute = "/api/private/ws"

// runTokenMessageRoute lists messages; a run token reads project and issue comments only, not
// direct or team messages.
const runTokenMessageRoute = "/api/private/message"

// runTokenReadRoutes are the reads outside a project a run token may make. Most list only the
// caller's visible projects or the caller itself; the report catalog is the same for everybody.
// The two attachment routes are not such lists: the attachment service applies the run scope to
// them. Every other route outside a project is refused.
var runTokenReadRoutes = map[string]bool{
	"/api/private/user":                              true,
	"/api/private/project":                           true,
	"/api/private/state":                             true,
	"/api/private/severity":                          true,
	"/api/private/issue-type":                        true,
	"/api/private/tag":                               true,
	"/api/private/custom-field":                      true,
	"/api/private/report/catalog":                    true,
	"/api/private/attachment/:id/download-temp-link": true,
	"/api/private/issue/:idIssue/attachment":         true,
}

// authenticateRunToken puts the run token's scope on the request context. A token without the
// agent's own access is admitted on the allowed routes only.
func authenticateRunToken(c *gin.Context, runTokenAuth RunTokenAuthenticator, bearer string) {
	user, scope, err := runTokenAuth.LookupRunToken(c.Request.Context(), bearer)
	if err != nil {
		c.AbortWithStatus(http.StatusServiceUnavailable)
		return
	}
	if user == nil || scope == nil {
		// Not AbortWithStatus: it writes the headers, and ErrorRenderer then adds no body.
		_ = c.Error(errs.ErrRunTokenInvalid)
		c.Status(errs.ErrRunTokenInvalid.HttpStatus())
		c.Abort()
		return
	}
	route := c.FullPath()
	if route == runTokenWebsocketRoute || (!scope.HasAgentAccess && !isRunTokenRouteAllowed(c.Request, route)) {
		c.AbortWithStatus(http.StatusForbidden)
		return
	}

	ctx := extctx.WithRunScope(extctx.WithApiKeyAuth(extctx.WithUser(c.Request.Context(), *user)), *scope)
	c.Request = c.Request.WithContext(ctx)
	c.Next()
}

// isRunTokenRouteAllowed matches the route pattern, not the URL, so an unmatched route is refused too.
func isRunTokenRouteAllowed(request *http.Request, route string) bool {
	switch request.Method {
	case http.MethodGet:
		if route == runTokenMessageRoute {
			return isProjectMessageQuery(request)
		}
		return runTokenReadRoutes[route] || route == runTokenProjectRoute || strings.HasPrefix(route, runTokenProjectRoute+"/")
	case http.MethodPost:
		return route == runTokenCompleteRoute
	default:
		return false
	}
}

// isProjectMessageQuery reads idMessageRecipientType like the message handler (first value), so
// both agree on the listed recipient type.
func isProjectMessageQuery(request *http.Request) bool {
	idType, err := strconv.ParseInt(request.URL.Query().Get("idMessageRecipientType"), 10, 64)
	if err != nil {
		return false
	}
	recipientType := model.MessageRecipientType(idType)
	return recipientType == model.ProjectRecipientType || recipientType == model.IssueRecipientType
}
