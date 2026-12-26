package test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/controller"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

// relationNoticeFixture serves the relation endpoints with a notifier that records what is sent.
type relationNoticeFixture struct {
	*hierarchyFixture
	notifier *notifytest.Recorder
	engine   *gin.Engine
	idAdmin  int64
}

func newRelationNoticeFixture(t *testing.T, name string) *relationNoticeFixture {
	f := &relationNoticeFixture{hierarchyFixture: newHierarchyFixture(t, name), notifier: &notifytest.Recorder{}}
	f.idAdmin = idOfUser(t, f.app, f.adminToken, "test@test.sk")
	relationNotice := service.NewIssueRelationNoticeService(injector.GetProjectMemberService(), f.notifier)
	relations := controller.NewIssueRelationController(
		injector.GetIssueRelationRepository(),
		injector.GetIssueRepository(),
		injector.GetProjectRepository(),
		injector.GetAclService(),
		f.notifier,
		injector.GetHierarchyRollupService(),
		injector.GetIssueHierarchyRepository(),
		injector.GetCustomFieldValueRepository(),
		injector.GetIssueHistoryService(),
		relationNotice,
		f.app.Pool,
	)
	cache, err := injector.GetCache()
	require.NoError(t, err)
	split := controller.NewSplitController(
		injector.GetSplitService(), injector.GetAclService(), cache,
		injector.GetIssueRepository(), injector.GetProjectRepository(), f.notifier, relationNotice,
	)
	f.engine = gin.New()
	f.engine.Use(func(c *gin.Context) {
		c.Request = c.Request.WithContext(extctx.WithUser(c.Request.Context(), model.User{IdUser: f.idAdmin}))
	})
	f.engine.POST("/project/:idProject/issue/:idIssuePublic/relation", relations.CreateRelation)
	f.engine.DELETE("/project/:idProject/issue/:idIssuePublic/relation/:idRelation", relations.DeleteRelation)
	f.engine.PUT("/project/:idProject/issue/:idIssuePublic/parent", relations.SetParent)
	f.engine.POST("/project/:idProject/issue/:idIssuePublic/split/accept", split.Accept)
	return f
}

func (f *relationNoticeFixture) send(method string, issue model.Issue, path, body string) *httptest.ResponseRecorder {
	return f.sendTo(f.idProject, method, issue, path, body)
}

func (f *relationNoticeFixture) sendTo(idProject int64, method string, issue model.Issue, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, fmt.Sprintf("/project/%d/issue/%d/%s", idProject, issue.IdIssuePublic, path), strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	f.engine.ServeHTTP(w, req)
	return w
}

func (f *relationNoticeFixture) relationNotices() []*notify.Notice {
	return noticesOf(f.notifier.Drain(), notify.SubjectRelation)
}

func noticesOf(notices []*notify.Notice, subject notify.NoticeSubject) []*notify.Notice {
	var matched []*notify.Notice
	for _, notice := range notices {
		if notice.Subject == subject {
			matched = append(matched, notice)
		}
	}
	return matched
}

func requireRelationNotice(t *testing.T, notice *notify.Notice, action notify.NoticeAction, idRelation int64, from, to model.Issue) {
	t.Helper()
	require.Equal(t, action, notice.Action)
	views, ok := notice.Payload.([]*model.ReadIssueRelationRes)
	require.True(t, ok, "relation notice must carry the relation views")
	require.Len(t, views, 2)
	for _, view := range views {
		require.Equal(t, from.IdProject, view.IdProject)
		require.Equal(t, idRelation, view.IdIssueRelation)
		require.Equal(t, from.IdIssuePublic, view.From.IdIssuePublic)
		require.Equal(t, to.IdIssuePublic, view.To.IdIssuePublic)
	}
}

func TestRelationNotice_CreateReachesEveryMemberIncludingTheAuthor(t *testing.T) {
	f := newRelationNoticeFixture(t, "relation-notice-create")
	f.userWithRole(t, "relation-notice-member@test.sk", string(model.RoleViewer))
	createUserAndLogin(t, f.app, f.adminToken, "relation-notice-stranger@test.sk")
	from, to := f.createIssue("From", nil, 0), f.createIssue("To", nil, 0)

	res := f.send("POST", from, "relation", fmt.Sprintf(`{"idIssuePublicTo":%d,"relationType":"relates_to"}`, to.IdIssuePublic))
	require.Equal(t, http.StatusOK, res.Code)
	var views []model.ReadIssueRelationRes
	require.NoError(t, json.NewDecoder(res.Body).Decode(&views))

	notices := f.relationNotices()
	require.Len(t, notices, 1)
	requireRelationNotice(t, notices[0], notify.ActionCreate, views[0].IdIssueRelation, from, to)
	require.Contains(t, notices[0].IdsUser, f.idAdmin)
	require.Contains(t, notices[0].IdsUser, idOfUser(t, f.app, f.adminToken, "relation-notice-member@test.sk"))
	require.NotContains(t, notices[0].IdsUser, idOfUser(t, f.app, f.adminToken, "relation-notice-stranger@test.sk"))
}

func TestRelationNotice_DeleteCarriesTheRemovedRelation(t *testing.T) {
	f := newRelationNoticeFixture(t, "relation-notice-delete")
	from, to := f.createIssue("From", nil, 0), f.createIssue("To", nil, 0)

	for _, relationType := range []string{"hierarchy", "schedule", "duplicates", "relates_to"} {
		t.Run(relationType, func(t *testing.T) {
			subType := ""
			if relationType == model.RelationTypeSchedule {
				subType = model.RelationSubTypeFinishToStart
			}
			res := f.relate(from, to, relationType, subType)
			requireStatus(t, res, http.StatusOK)
			var views []model.ReadIssueRelationRes
			require.NoError(t, json.NewDecoder(res.Body).Decode(&views))

			deleted := f.send("DELETE", from, fmt.Sprintf("relation/%d", views[0].IdIssueRelation), "")
			require.Equal(t, http.StatusOK, deleted.Code)

			notices := f.relationNotices()
			require.Len(t, notices, 1)
			requireRelationNotice(t, notices[0], notify.ActionDelete, views[0].IdIssueRelation, from, to)
			require.Contains(t, notices[0].IdsUser, f.idAdmin)
		})
	}
}

func TestRelationNotice_ChangingTheParentAnnouncesBothRelations(t *testing.T) {
	f := newRelationNoticeFixture(t, "relation-notice-parent")
	oldParent, newParent, child := f.createIssue("Old", nil, 0), f.createIssue("New", nil, 0), f.createIssue("Child", nil, 0)
	idOld := f.link(oldParent, child)

	res := f.send("PUT", child, "parent", fmt.Sprintf(`{"idParent":%d}`, newParent.IdIssuePublic))
	require.Equal(t, http.StatusOK, res.Code)
	var out struct {
		Relations []model.ReadIssueRelationRes `json:"relations"`
	}
	require.NoError(t, json.NewDecoder(res.Body).Decode(&out))
	require.Len(t, out.Relations, 2)

	notices := f.relationNotices()
	require.Len(t, notices, 2)
	requireRelationNotice(t, notices[0], notify.ActionDelete, idOld, oldParent, child)
	requireRelationNotice(t, notices[1], notify.ActionCreate, out.Relations[0].IdIssueRelation, newParent, child)
}

func TestRelationNotice_DeletingAnUnknownOrForeignRelationIsSilent(t *testing.T) {
	f := newRelationNoticeFixture(t, "relation-notice-unknown")
	from, to := f.createIssue("From", nil, 0), f.createIssue("To", nil, 0)
	idRelation := f.link(from, to)
	idOther := createProject(t, f.app, f.adminToken, "relation-notice-other")

	require.Equal(t, http.StatusOK, f.send("DELETE", from, "relation/999999999", "").Code)
	require.Equal(t, http.StatusOK, f.sendTo(idOther, "DELETE", from, fmt.Sprintf("relation/%d", idRelation), "").Code)

	require.Empty(t, f.notifier.Drain())
	require.Equal(t, from.IdIssuePublic, f.parentOf(to))
}

func TestRelation_SetParentLosingARaceIsAConflict(t *testing.T) {
	f := newRelationNoticeFixture(t, "relation-parent-race")
	winner, loser, child := f.createIssue("Winner", nil, 0), f.createIssue("Loser", nil, 0), f.createIssue("Child", nil, 0)
	tx, err := f.app.Pool.Begin(t.Context())
	require.NoError(t, err)
	_, err = injector.GetIssueRelationRepository().InsertRelation(extctx.WithTx(t.Context(), tx), &model.IssueRelation{
		IdProject: f.idProject, IdIssueFrom: winner.IdIssue, IdIssueTo: child.IdIssue,
		RelationType: model.RelationTypeHierarchy, CreatedBy: f.idAdmin,
	})
	require.NoError(t, err)

	done := make(chan int, 1)
	go func() {
		done <- f.send("PUT", child, "parent", fmt.Sprintf(`{"idParent":%d}`, loser.IdIssuePublic)).Code
	}()
	time.Sleep(300 * time.Millisecond)
	require.NoError(t, tx.Commit(t.Context()))

	require.Equal(t, http.StatusConflict, <-done)
	require.Empty(t, f.relationNotices())
	require.Equal(t, winner.IdIssuePublic, f.parentOf(child))
}

func TestSplitNotice_AcceptAnnouncesSubtasksRelationsAndAncestors(t *testing.T) {
	f := newRelationNoticeFixture(t, "split-notice")
	grandparent := f.createIssue("Grandparent", nil, 0)
	parent := f.createIssue("Parent", nil, 0)
	scheduled := f.createIssue("Scheduled", ptr(day(1)), 3600)
	f.link(grandparent, parent)
	f.link(parent, scheduled)

	res := f.send("POST", parent, "split/accept", `{"children":[{"title":"One","description":"d"},{"title":"Two","description":"d"}]}`)
	require.Equal(t, http.StatusOK, res.Code)
	var out model.SplitAcceptRes
	require.NoError(t, json.NewDecoder(res.Body).Decode(&out))
	require.Len(t, out.Children, 2)

	notices := f.notifier.Drain()
	var created, updated []int64
	for _, notice := range noticesOf(notices, notify.SubjectIssue) {
		issue, ok := notice.Payload.(*model.Issue)
		require.True(t, ok)
		require.Contains(t, notice.IdsUser, f.idAdmin)
		if notice.Action == notify.ActionCreate {
			created = append(created, issue.IdIssue)
		} else {
			updated = append(updated, issue.IdIssue)
		}
	}
	require.Equal(t, []int64{out.Children[0].IdIssue, out.Children[1].IdIssue}, created)
	require.ElementsMatch(t, []int64{parent.IdIssue, grandparent.IdIssue}, updated)

	relations := noticesOf(notices, notify.SubjectRelation)
	require.Len(t, relations, 2)
	for i, notice := range relations {
		views := notice.Payload.([]*model.ReadIssueRelationRes)
		requireRelationNotice(t, notice, notify.ActionCreate, views[0].IdIssueRelation, parent, *out.Children[i])
	}
}

func TestSplitNotice_RejectedSplitIsSilent(t *testing.T) {
	f := newRelationNoticeFixture(t, "split-notice-rejected")
	parent := f.createIssue("Parent", nil, 0)

	require.Equal(t, http.StatusBadRequest, f.send("POST", parent, "split/accept", `{"children":[]}`).Code)

	require.Empty(t, f.notifier.Drain())
}
