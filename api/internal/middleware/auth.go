package middleware

import (
	"context"
	"net/http"
	"strings"

	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/gin-gonic/gin"
)

// ApiKeyAuthenticator is the narrow interface required by the Auth middleware.
// Keeping it here (not importing the full service package) avoids an import
// cycle from middleware → service → repository → middleware via transitive
// DI dependencies, and follows the "accept interfaces at the point of use" rule.
type ApiKeyAuthenticator interface {
	LookupSession(ctx context.Context, rawKey string) (*model.ApiKeySession, error)
	CheckRateLimit(ctx context.Context, idApiKey int64, limitPerMin int) error
}

// RunTokenAuthenticator resolves a run token to the agent and the scope of its
// running attempt. A nil user means the token does not authenticate;
// a non-nil error means the lookup itself failed.
type RunTokenAuthenticator interface {
	LookupRunToken(ctx context.Context, rawToken string) (*model.User, *extctx.RunScope, error)
}

// SessionAuthenticator resolves a session token. A nil user means the token does not
// authenticate; a non-nil error means the lookup itself failed.
type SessionAuthenticator interface {
	LookupUserSession(ctx context.Context, rawToken string) (*model.User, error)
}

// websocketProtocolMarker precedes the session token in the Sec-WebSocket-Protocol
// header. The browser WebSocket API cannot set request headers, so the SPA offers
// the token as a subprotocol value instead; the marker tells the two apart.
const websocketProtocolMarker = "Authorization"

// bearerFromWebsocketProtocol extracts the session token from a
// `Sec-WebSocket-Protocol: Authorization, <token>` handshake header. It returns
// "" for any other subprotocol offer, so unrelated protocols never authenticate.
func bearerFromWebsocketProtocol(header string) string {
	if header == "" {
		return ""
	}
	parts := strings.Split(header, ",")
	if len(parts) != 2 || strings.TrimSpace(parts[0]) != websocketProtocolMarker {
		return ""
	}
	return strings.TrimSpace(parts[1])
}

// Auth picks the only lookup of a bearer by its prefix, so a token of one kind is never tried as another.
func Auth(sessionAuth SessionAuthenticator, apiKeyAuth ApiKeyAuthenticator, runTokenAuth RunTokenAuthenticator) gin.HandlerFunc {
	return func(c *gin.Context) {
		bearer := extctx.BearerToken(c.GetHeader("Authorization"))
		if bearer == "" {
			bearer = bearerFromWebsocketProtocol(c.GetHeader("Sec-WebSocket-Protocol"))
		}

		switch {
		case strings.HasPrefix(bearer, extctx.RunTokenPrefix):
			authenticateRunToken(c, runTokenAuth, bearer)
		case strings.HasPrefix(bearer, extctx.SessionTokenPrefix):
			authenticateSession(c, sessionAuth, bearer)
		case strings.HasPrefix(bearer, extctx.ApiKeyPrefix):
			authenticateApiKey(c, apiKeyAuth, bearer)
		default:
			c.AbortWithStatus(http.StatusUnauthorized)
		}
	}
}

func authenticateSession(c *gin.Context, sessionAuth SessionAuthenticator, bearer string) {
	user, err := sessionAuth.LookupUserSession(c.Request.Context(), bearer)
	if err != nil {
		// Cache infra failure, not an invalid token — 401 here would make
		// the client discard a still-valid session and force a re-login.
		c.AbortWithStatus(http.StatusServiceUnavailable)
		return
	}
	if user == nil {
		c.AbortWithStatus(http.StatusUnauthorized)
		return
	}
	// No isActive check here on purpose: snapshots minted before the
	// is_active column existed deserialize with IsActive=false and
	// would log every existing user out on deploy. A disable is
	// enforced by invalidating the user's sessions (UserService) —
	// Login refuses disabled accounts, so no isActive=false session
	// can be created after the deploy.
	c.Request = c.Request.WithContext(extctx.WithUser(c.Request.Context(), *user))
	c.Next()
}

func authenticateApiKey(c *gin.Context, apiKeyAuth ApiKeyAuthenticator, bearer string) {
	// LookupSession returns nil, nil for an unknown/expired key; a non-nil
	// error means the lookup itself failed (cache/DB down).
	session, err := apiKeyAuth.LookupSession(c.Request.Context(), bearer)
	if err != nil {
		c.AbortWithStatus(http.StatusServiceUnavailable)
		return
	}
	if session == nil {
		c.AbortWithStatus(http.StatusUnauthorized)
		return
	}
	// A cached snapshot can predate a disable; reject it like an unknown key
	// (LookupSession already filters disabled users on the DB path and drops
	// stale entries on its cache path).
	if !session.User.IsActive {
		c.AbortWithStatus(http.StatusUnauthorized)
		return
	}

	if err := apiKeyAuth.CheckRateLimit(c.Request.Context(), session.IdApiKey, session.RateLimitPerMin); err != nil {
		c.AbortWithStatus(http.StatusTooManyRequests)
		return
	}

	ctx := extctx.WithApiKeyAuth(extctx.WithUser(c.Request.Context(), session.User))
	c.Request = c.Request.WithContext(ctx)
	c.Next()
}
