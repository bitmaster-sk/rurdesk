package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
)

func TestHumanOnly(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cases := []struct {
		name       string
		user       *model.User
		wantStatus int
	}{
		{name: "person", user: &model.User{IdUser: 1}, wantStatus: http.StatusOK},
		{name: "agent", user: &model.User{IdUser: 2, IsAgent: true}, wantStatus: http.StatusForbidden},
		{name: "no user", wantStatus: http.StatusForbidden},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			isHandled := false
			router := gin.New()
			router.Use(ErrorRenderer())
			router.POST("/", HumanOnly(), func(c *gin.Context) {
				isHandled = true
				c.Status(http.StatusOK)
			})
			req := httptest.NewRequest(http.MethodPost, "/", nil)
			if tc.user != nil {
				req = req.WithContext(extctx.WithUser(req.Context(), *tc.user))
			}
			recorder := httptest.NewRecorder()

			router.ServeHTTP(recorder, req)

			assert.Equal(t, tc.wantStatus, recorder.Code)
			assert.Equal(t, tc.wantStatus == http.StatusOK, isHandled)
			if tc.wantStatus == http.StatusForbidden {
				assert.Contains(t, recorder.Body.String(), `"code":"FORBIDDEN"`)
				assert.Contains(t, recorder.Body.String(), "agents cannot use this run action")
			}
		})
	}
}
