package middleware

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
)

type fakeSessionAuth struct {
	user     *model.User
	err      error
	isCalled bool
}

func (f *fakeSessionAuth) LookupUserSession(_ context.Context, _ string) (*model.User, error) {
	f.isCalled = true
	return f.user, f.err
}

type fakeApiKeyAuth struct {
	session      *model.ApiKeySession
	lookupErr    error
	rateLimitErr error
	lookupCalled bool
}

func (f *fakeApiKeyAuth) LookupSession(_ context.Context, _ string) (*model.ApiKeySession, error) {
	f.lookupCalled = true
	return f.session, f.lookupErr
}

func (f *fakeApiKeyAuth) CheckRateLimit(_ context.Context, _ int64, _ int) error {
	return f.rateLimitErr
}

func performAuthRequest(t *testing.T, sessionAuth SessionAuthenticator, apiKeyAuth ApiKeyAuthenticator, token string) *httptest.ResponseRecorder {
	t.Helper()
	if token == "" {
		return performAuthHeaderRequest(t, sessionAuth, apiKeyAuth, "")
	}
	return performAuthHeaderRequest(t, sessionAuth, apiKeyAuth, "Bearer "+token)
}

func performAuthHeaderRequest(t *testing.T, sessionAuth SessionAuthenticator, apiKeyAuth ApiKeyAuthenticator, header string) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.GET("/protected", Auth(sessionAuth, apiKeyAuth, &fakeRunTokenAuth{}), func(c *gin.Context) {
		c.Status(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodGet, "/protected", nil)
	if header != "" {
		req.Header.Set("Authorization", header)
	}
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, req)
	return recorder
}

func validSessionAuth() *fakeSessionAuth {
	return &fakeSessionAuth{user: &model.User{IdUser: 1, Name: "John Snow", IsActive: true}}
}

const sessionBearer = "rat_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

const rawApiKeyBearer = "rak_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

func TestAuthMissingBearerIsUnauthorized(t *testing.T) {
	apiKeyAuth := &fakeApiKeyAuth{}
	recorder := performAuthRequest(t, &fakeSessionAuth{}, apiKeyAuth, "")

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
	assert.False(t, apiKeyAuth.lookupCalled)
}

func TestAuthValidSessionPasses(t *testing.T) {
	sessionAuth := validSessionAuth()
	recorder := performAuthRequest(t, sessionAuth, &fakeApiKeyAuth{}, sessionBearer)

	assert.Equal(t, http.StatusOK, recorder.Code)
}

// A session snapshot predating the is_active column deserializes with
// IsActive=false; it must still authenticate — otherwise deploying the column
// would log every existing user out. Disabling a user is enforced by session
// invalidation (and Login refusing disabled accounts), not by this middleware.
func TestAuthLegacySessionSnapshotWithoutIsActivePasses(t *testing.T) {
	sessionAuth := &fakeSessionAuth{user: &model.User{IdUser: 1, Name: "John Snow", IsActive: false}}
	recorder := performAuthRequest(t, sessionAuth, &fakeApiKeyAuth{}, sessionBearer)

	assert.Equal(t, http.StatusOK, recorder.Code)
}

func TestAuthUnknownTokenIsUnauthorized(t *testing.T) {
	apiKeyAuth := &fakeApiKeyAuth{}
	recorder := performAuthRequest(t, &fakeSessionAuth{}, apiKeyAuth, sessionBearer)

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
	assert.False(t, apiKeyAuth.lookupCalled, "an unknown session must not fall through to the api-key path")
}

func TestAuthTokenWithoutKnownPrefixIsNeverLookedUp(t *testing.T) {
	for name, token := range map[string]string{
		"plain":            "some-session-token",
		"uuid":             "7b0c4f0e-6f0e-4b52-9d0c-0f6f3c1f7a11",
		"64 hex":           strings.Repeat("0123456789abcdef", 4),
		"redis key":        "auth:apikey:" + strings.Repeat("0", 64),
		"session key":      "session:" + strings.Repeat("0", 64),
		"uppercase prefix": strings.ToUpper(sessionBearer),
	} {
		t.Run(name, func(t *testing.T) {
			sessionAuth := validSessionAuth()
			apiKeyAuth := &fakeApiKeyAuth{session: &model.ApiKeySession{IdApiKey: 7, User: model.User{IdUser: 2, IsActive: true}}}
			runTokenAuth := validRunTokenAuth()
			gin.SetMode(gin.TestMode)
			router := gin.New()
			router.GET("/protected", Auth(sessionAuth, apiKeyAuth, runTokenAuth), func(c *gin.Context) {
				c.Status(http.StatusOK)
			})
			req := httptest.NewRequest(http.MethodGet, "/protected", nil)
			req.Header.Set("Authorization", "Bearer "+token)
			recorder := httptest.NewRecorder()
			router.ServeHTTP(recorder, req)

			assert.Equal(t, http.StatusUnauthorized, recorder.Code)
			assert.False(t, sessionAuth.isCalled)
			assert.False(t, apiKeyAuth.lookupCalled)
			assert.False(t, runTokenAuth.lookupCalled)
		})
	}
}

func TestAuthBareSessionTokenIsUnauthorized(t *testing.T) {
	sessionAuth := validSessionAuth()
	recorder := performAuthHeaderRequest(t, sessionAuth, &fakeApiKeyAuth{}, sessionBearer)

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
}

func TestAuthBareApiKeyIsUnauthorized(t *testing.T) {
	apiKeyAuth := &fakeApiKeyAuth{session: &model.ApiKeySession{IdApiKey: 7, User: model.User{IdUser: 2, IsActive: true}}}
	recorder := performAuthHeaderRequest(t, &fakeSessionAuth{}, apiKeyAuth, rawApiKeyBearer)

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
	assert.False(t, apiKeyAuth.lookupCalled)
}

func TestAuthBearerSchemeIsCaseInsensitive(t *testing.T) {
	sessionAuth := validSessionAuth()
	recorder := performAuthHeaderRequest(t, sessionAuth, &fakeApiKeyAuth{}, "bearer "+sessionBearer)

	assert.Equal(t, http.StatusOK, recorder.Code)
}

func TestAuthBearerWithoutTokenIsUnauthorized(t *testing.T) {
	apiKeyAuth := &fakeApiKeyAuth{}
	recorder := performAuthHeaderRequest(t, validSessionAuth(), apiKeyAuth, "Bearer ")

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
	assert.False(t, apiKeyAuth.lookupCalled)
}

func TestAuthCacheInfraErrorIsServiceUnavailable(t *testing.T) {
	apiKeyAuth := &fakeApiKeyAuth{}
	sessionAuth := &fakeSessionAuth{err: errors.New("dial tcp: connection refused")}
	recorder := performAuthRequest(t, sessionAuth, apiKeyAuth, sessionBearer)

	assert.Equal(t, http.StatusServiceUnavailable, recorder.Code)
	assert.False(t, apiKeyAuth.lookupCalled, "infra error must not fall through to the api-key path")
}

func TestAuthApiKeyLookupInfraErrorIsServiceUnavailable(t *testing.T) {
	apiKeyAuth := &fakeApiKeyAuth{lookupErr: errors.New("looking up api key: db down")}
	recorder := performAuthRequest(t, &fakeSessionAuth{}, apiKeyAuth, rawApiKeyBearer)

	assert.Equal(t, http.StatusServiceUnavailable, recorder.Code)
}

func TestAuthUnknownApiKeyIsUnauthorized(t *testing.T) {
	apiKeyAuth := &fakeApiKeyAuth{}
	recorder := performAuthRequest(t, &fakeSessionAuth{}, apiKeyAuth, rawApiKeyBearer)

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
}

func TestAuthDisabledApiKeyUserIsUnauthorized(t *testing.T) {
	// Mirrors a snapshot cached before the user was disabled: the session user
	// carries isActive=false and must be rejected like an unknown key.
	apiKeyAuth := &fakeApiKeyAuth{session: &model.ApiKeySession{
		IdApiKey: 7,
		User:     model.User{IdUser: 2, Name: "Agent", IsActive: false},
	}}
	recorder := performAuthRequest(t, &fakeSessionAuth{}, apiKeyAuth, rawApiKeyBearer)

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
}

func TestAuthValidApiKeyPasses(t *testing.T) {
	apiKeyAuth := &fakeApiKeyAuth{session: &model.ApiKeySession{
		IdApiKey: 7,
		User:     model.User{IdUser: 2, Name: "Agent", IsActive: true},
	}}
	recorder := performAuthRequest(t, &fakeSessionAuth{}, apiKeyAuth, rawApiKeyBearer)

	assert.Equal(t, http.StatusOK, recorder.Code)
}

func TestAuthRateLimitedApiKeyIsTooManyRequests(t *testing.T) {
	apiKeyAuth := &fakeApiKeyAuth{
		session:      &model.ApiKeySession{IdApiKey: 7, User: model.User{IdUser: 2, IsActive: true}},
		rateLimitErr: errors.New("rate limited"),
	}
	recorder := performAuthRequest(t, &fakeSessionAuth{}, apiKeyAuth, rawApiKeyBearer)

	assert.Equal(t, http.StatusTooManyRequests, recorder.Code)
}

func TestAuthApiKeyBearerNeverReadsSessions(t *testing.T) {
	apiKeyAuth := &fakeApiKeyAuth{session: &model.ApiKeySession{
		IdApiKey: 7,
		User:     model.User{IdUser: 2, IsActive: true},
	}}
	sessionAuth := &fakeSessionAuth{err: errors.New("dial tcp: connection refused")}
	recorder := performAuthRequest(t, sessionAuth, apiKeyAuth, rawApiKeyBearer)

	assert.Equal(t, http.StatusOK, recorder.Code)
	assert.False(t, sessionAuth.isCalled)
}

// performSubprotocolRequest issues a request authenticated the way the browser
// authenticates a WebSocket handshake: the token rides in Sec-WebSocket-Protocol,
// because the WebSocket API cannot set an Authorization header.
func performSubprotocolRequest(t *testing.T, sessionAuth SessionAuthenticator, protocols string) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.GET("/protected", Auth(sessionAuth, &fakeApiKeyAuth{}, &fakeRunTokenAuth{}), func(c *gin.Context) {
		c.Status(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodGet, "/protected", nil)
	req.Header.Set("Sec-WebSocket-Protocol", protocols)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, req)
	return recorder
}

func TestAuthAcceptsTokenFromWebsocketSubprotocol(t *testing.T) {
	sessionAuth := validSessionAuth()
	recorder := performSubprotocolRequest(t, sessionAuth, "Authorization, "+sessionBearer)

	assert.Equal(t, http.StatusOK, recorder.Code)
}

func TestAuthUnknownSubprotocolTokenIsUnauthorized(t *testing.T) {
	recorder := performSubprotocolRequest(t, &fakeSessionAuth{}, "Authorization, "+sessionBearer)

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
}

// Only the "Authorization" marker carries a token. A handshake offering some
// other subprotocol must not be treated as authenticated.
func TestAuthIgnoresUnrelatedSubprotocol(t *testing.T) {
	sessionAuth := validSessionAuth()
	recorder := performSubprotocolRequest(t, sessionAuth, "graphql-ws")

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
}

func TestAuthMarkerWithoutTokenIsUnauthorized(t *testing.T) {
	sessionAuth := validSessionAuth()
	recorder := performSubprotocolRequest(t, sessionAuth, "Authorization")

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
}

// The Authorization cookie must not authenticate: it is a second copy of the
// session token with different scoping (cookies ignore the port) and a
// different lifetime (session cookie vs localStorage), which would silently
// break the WebSocket while REST kept working.
func TestAuthCookieIsNotAnAuthSource(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.GET("/protected", Auth(validSessionAuth(), &fakeApiKeyAuth{}, &fakeRunTokenAuth{}), func(c *gin.Context) {
		c.Status(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodGet, "/protected", nil)
	req.AddCookie(&http.Cookie{Name: "Authorization", Value: sessionBearer})
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, req)

	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
}
