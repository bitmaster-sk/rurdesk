package test

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/stretchr/testify/suite"
)

const (
	sessionKeyUserEmail    = "session-key@test.sk"
	sessionKeyUserPassword = "kreslo"
)

type SessionKeySuite struct {
	suite.Suite
	App        *issue.Application
	AdminToken string
	AdminID    int64
	UserID     int64
}

func (s *SessionKeySuite) SetupSuite() {
	s.App = Setup(s.T())
	s.AdminToken = Token(s.T(), s.App)
	s.AdminID = idOfUser(s.T(), s.App, s.AdminToken, "test@test.sk")
	createUserAsAdmin(s.T(), s.App, s.AdminToken,
		`{"name":"session key tester","email":"`+sessionKeyUserEmail+`","password":"`+sessionKeyUserPassword+`"}`)
	s.UserID = idOfUser(s.T(), s.App, s.AdminToken, sessionKeyUserEmail)
}

func (s *SessionKeySuite) TearDownSuite() {
	s.App.Pool.Exec(context.Background(), "DELETE FROM users.user WHERE email = $1", sessionKeyUserEmail)
}

func (s *SessionKeySuite) SetupTest() {
	s.Require().NoError(injector.GetUserService().InvalidateUserSessions(context.Background(), s.UserID))
}

func (s *SessionKeySuite) login() string {
	res := Request(s.T(), s.App, "POST", "/api/public/login",
		`{"email":"`+sessionKeyUserEmail+`","password":"`+sessionKeyUserPassword+`"}`, "")
	s.Require().Equal(http.StatusOK, res.StatusCode)
	var tk struct {
		Token string `json:"token"`
	}
	s.Require().NoError(json.NewDecoder(res.Body).Decode(&tk))
	return tk.Token
}

func (s *SessionKeySuite) indexKey() string {
	return constants.SessionIndexPrefix + strconv.FormatInt(s.UserID, 10)
}

func (s *SessionKeySuite) hasKey(key string) bool {
	count, err := s.App.Cache.Exists(context.Background(), key).Result()
	s.Require().NoError(err)
	return count == 1
}

func (s *SessionKeySuite) store(key, value string) {
	s.Require().NoError(s.App.Cache.Set(context.Background(), key, value, time.Minute).Err())
	s.T().Cleanup(func() { s.App.Cache.Del(context.Background(), key) })
}

func (s *SessionKeySuite) statusOf(url, token string) int {
	return Request(s.T(), s.App, "GET", url, "", token).StatusCode
}

func (s *SessionKeySuite) Test_Login_KeepsTheRawTokenOutOfRedis() {
	token := s.login()

	s.Regexp(`^rat_[0-9a-f]{64}$`, token)
	s.False(s.hasKey(token), "the token itself must not be a Redis key")
	s.True(strings.HasPrefix(service.SessionKey(token), "session:"))
	s.True(s.hasKey(service.SessionKey(token)))
	members, err := s.App.Cache.SMembers(context.Background(), s.indexKey()).Result()
	s.Require().NoError(err)
	s.Equal([]string{service.SessionKey(token)}, members)
	s.Equal(http.StatusOK, s.statusOf("/api/private/user", token))
}

func (s *SessionKeySuite) Test_RedisKeyAsBearer_IsUnauthorized() {
	token := s.login()
	unknownKey := "rak_" + strings.Repeat("ab", 32)
	s.Require().Equal(http.StatusUnauthorized, s.statusOf("/api/private/user", unknownKey))
	negativeCacheKey := "auth:apikey:" + service.HashApiKey(unknownKey)
	s.Require().True(s.hasKey(negativeCacheKey), "the refused key must be negatively cached")

	adminSnapshot := `{"idUser":` + strconv.FormatInt(s.AdminID, 10) + `}`
	uuidKey := "7b0c4f0e-6f0e-4b52-9d0c-0f6f3c1f7a11"
	s.store("sso:code:x", adminSnapshot)
	s.store(uuidKey, adminSnapshot)

	for name, key := range map[string]string{
		"negative api key cache": negativeCacheKey,
		"session index":          s.indexKey(),
		"session":                service.SessionKey(token),
		"sso code":               "sso:code:x",
		"pre-prefix session":     uuidKey,
	} {
		s.Run(name, func() {
			s.Require().True(s.hasKey(key))
			s.Equal(http.StatusUnauthorized, s.statusOf("/api/private/users", key))
		})
	}
}

func (s *SessionKeySuite) Test_UnusableSessionValue_IsUnauthorized() {
	token := "rat_" + strings.Repeat("cd", 32)
	for _, value := range []string{"not-json", "null", "{}"} {
		s.Run(value, func() {
			s.store(service.SessionKey(token), value)
			s.Equal(http.StatusUnauthorized, s.statusOf("/api/private/user", token))
		})
	}
}

func (s *SessionKeySuite) Test_Logout_DeletesTheSession() {
	token := s.login()

	res := Request(s.T(), s.App, "DELETE", "/api/private/logout", "", token)
	s.Require().Equal(http.StatusOK, res.StatusCode)

	s.False(s.hasKey(service.SessionKey(token)))
	s.Equal(http.StatusUnauthorized, s.statusOf("/api/private/user", token))
}

func (s *SessionKeySuite) Test_PasswordChange_KeepsOnlyTheActingSession() {
	acting := s.login()
	other := s.login()

	res := Request(s.T(), s.App, "PUT", "/api/private/user/password",
		`{"currentPassword":"`+sessionKeyUserPassword+`","newPassword":"`+sessionKeyUserPassword+`"}`, acting)
	s.Require().Equal(http.StatusOK, res.StatusCode, readBody(s.T(), res))

	s.Equal(http.StatusOK, s.statusOf("/api/private/user", acting))
	s.Equal(http.StatusUnauthorized, s.statusOf("/api/private/user", other))
}

func (s *SessionKeySuite) Test_ProfileUpdate_IsVisibleInTheSession() {
	token := s.login()

	res := Request(s.T(), s.App, "PATCH", "/api/private/user", `{"name":"renamed in session"}`, token)
	s.Require().Equal(http.StatusOK, res.StatusCode)

	userRes := Request(s.T(), s.App, "GET", "/api/private/user", "", token)
	s.Require().Equal(http.StatusOK, userRes.StatusCode)
	var user model.User
	s.Require().NoError(json.NewDecoder(userRes.Body).Decode(&user))
	s.Equal("renamed in session", user.Name)
}

func (s *SessionKeySuite) Test_ProfileUpdate_WithApiKey_StoresNoSession() {
	res := Request(s.T(), s.App, "POST", "/api/private/user/api-key", `{"name":"profile"}`, s.login())
	s.Require().Equal(http.StatusCreated, res.StatusCode)
	var key model.CreateApiKeyRes
	s.Require().NoError(json.NewDecoder(res.Body).Decode(&key))

	res = Request(s.T(), s.App, "PATCH", "/api/private/user", `{"name":"renamed by key"}`, key.RawKey)
	s.Require().Equal(http.StatusOK, res.StatusCode)

	s.False(s.hasKey(key.RawKey))
	s.False(s.hasKey(service.SessionKey(key.RawKey)))
}

func (s *SessionKeySuite) Test_ProfileUpdate_AfterLogout_DoesNotReviveTheSession() {
	token := s.login()
	users := injector.GetUserService()
	s.Require().NoError(users.Logout(context.Background(), token))

	s.Require().NoError(users.Update(context.Background(), token, model.User{IdUser: s.UserID}, "late rename", "#112233"))

	s.False(s.hasKey(service.SessionKey(token)))
}

func Test_RunSessionKeySuite(t *testing.T) {
	suite.Run(t, new(SessionKeySuite))
}
