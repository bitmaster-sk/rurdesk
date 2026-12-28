package test

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/controller"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestMessageNotice_IssueCommentReachesEveryMemberIncludingTheAuthor(t *testing.T) {
	f := newHierarchyFixture(t, "message-notice-comment")
	f.userWithRole(t, "message-notice-member@test.sk", string(model.RoleMember))
	createUserAndLogin(t, f.app, f.adminToken, "message-notice-stranger@test.sk")
	idAuthor := idOfUser(t, f.app, f.adminToken, "test@test.sk")
	idMember := idOfUser(t, f.app, f.adminToken, "message-notice-member@test.sk")
	issue := f.createIssue("Commented", nil, 0)

	notifier := &notifytest.Recorder{}
	messages := controller.NewMessageController(
		injector.GetMessageRepository(),
		injector.GetTeamRepository(),
		injector.GetProjectRepository(),
		injector.GetUserRepository(),
		injector.GetIssueRepository(),
		injector.GetAgentRunRepository(),
		notifier,
		injector.GetAclService(),
		injector.GetMessageAccessService(),
		injector.GetMessageAnchorService(),
		injector.GetAttachmentLinkService(),
		injector.GetNotificationService(),
		injector.GetIssueParticipantRepository(),
		f.app.Pool,
	)
	engine := gin.New()
	engine.Use(func(c *gin.Context) {
		c.Request = c.Request.WithContext(extctx.WithUser(c.Request.Context(), model.User{IdUser: idAuthor}))
	})
	engine.POST("/message", messages.CreateMessage)

	body := fmt.Sprintf(`{"idMessageRecipientType":4,"idRecipient":%d,"message":"look @[member](user:%d)"}`, issue.IdIssue, idMember)
	req := httptest.NewRequest(http.MethodPost, "/message", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	res := httptest.NewRecorder()
	engine.ServeHTTP(res, req)
	require.Equal(t, http.StatusOK, res.Code, res.Body.String())

	var idsRecipient []int64
	for _, notice := range noticesOf(notifier.Drain(), notify.SubjectMessage) {
		require.Equal(t, notify.ActionCreate, notice.Action)
		idsRecipient = append(idsRecipient, notice.IdUser)
	}
	require.ElementsMatch(t, []int64{idAuthor, idMember}, idsRecipient)

	require.Equal(t, 1, issueNotificationCount(t, f, idMember, issue.IdIssue))
	require.Zero(t, issueNotificationCount(t, f, idAuthor, issue.IdIssue), "an own comment is no notification")
}

func issueNotificationCount(t *testing.T, f *hierarchyFixture, idUser, idIssue int64) int {
	t.Helper()
	var count int
	require.NoError(t, f.app.Pool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM notification.notification WHERE id_user = $1 AND ref_type = 'issue' AND ref_id = $2`,
		idUser, strconv.FormatInt(idIssue, 10)).Scan(&count))
	return count
}
