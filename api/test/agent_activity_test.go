package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"

	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

const activityURL = "/api/private/agent/activity"

func (s *AgentFleetSuite) activityPage(token, query string) model.AgentActivityPageRes {
	s.T().Helper()
	res := Request(s.T(), s.App, "GET", activityURL+"?"+query, "", token)
	body := readBody(s.T(), res)
	s.Require().Equal(http.StatusOK, res.StatusCode, body)
	var page model.AgentActivityPageRes
	s.Require().NoError(json.Unmarshal([]byte(body), &page))
	return page
}

func (s *AgentFleetSuite) activityOf(token string, idAgent int64) []*model.AgentActivityItem {
	s.T().Helper()
	return s.activityPage(token, fmt.Sprintf("limit=100&idUserAgent=%d", idAgent)).Items
}

func activityTypes(items []*model.AgentActivityItem) []string {
	types := []string{}
	for _, item := range items {
		types = append(types, item.Type)
	}
	return types
}

func (s *AgentFleetSuite) transitionAs(idRun int64, from, to, actorType string, idUser *int64, reason string) {
	s.T().Helper()
	_, err := injector.GetAgentRunRepository().TransitionPhase(context.Background(), idRun, from, to, actorType, idUser, reason)
	s.Require().NoError(err)
}

func (s *AgentFleetSuite) activityStatus(query string) int {
	s.T().Helper()
	res := Request(s.T(), s.App, "GET", activityURL+query, "", s.TokenA)
	readBody(s.T(), res)
	return res.StatusCode
}

func (s *AgentFleetSuite) TestActivityShowsTheRunsOfOwnProjects() {
	idAgent := s.newAgent("activity projects", s.IdProjectA, s.IdProjectB)
	inA := s.newIssue(s.IdProjectA, idAgent, "activity in a")
	idRunA := s.newIssueRun(idAgent, inA, "queued")
	s.newTask(idRunA, idAgent, "design", "active")
	s.transition(idRunA, "queued", "in_progress")
	inB := s.newIssue(s.IdProjectB, idAgent, "activity in b")
	idRunB := s.newIssueRun(idAgent, inB, "in_progress")
	s.newTask(idRunB, idAgent, "implementation", "failed")
	s.transition(idRunB, "in_progress", "failed")
	idRelease := s.newRelease("activity release")
	idRunNotes := s.newReleaseRun(idAgent, idRelease, "in_progress")
	s.newTask(idRunNotes, idAgent, "release_notes", "completed")
	s.transitionAs(idRunNotes, "in_progress", "done", "agent", nil, "complete_stage:output_submitted")

	ofA := s.activityOf(s.TokenA, idAgent)

	s.Require().Len(ofA, 2)
	s.NotZero(ofA[0].IdEvent)
	s.False(ofA[0].CreatedAt.IsZero())
	s.Equal(&model.AgentActivityItem{
		IdEvent: ofA[0].IdEvent, CreatedAt: ofA[0].CreatedAt, Type: "done", Stage: ptr("release_notes"),
		IdUserAgent: idAgent, IdProject: ptr(s.IdProjectA), IdRelease: &idRelease, ReleaseName: ptr("activity release"),
	}, ofA[0])
	s.Equal(&model.AgentActivityItem{
		IdEvent: ofA[1].IdEvent, CreatedAt: ofA[1].CreatedAt, Type: "started", Stage: ptr("design"),
		IdUserAgent: idAgent, IdProject: ptr(s.IdProjectA), IdIssuePublic: ptr(inA.IdIssuePublic), IssueTitle: ptr("activity in a"),
	}, ofA[1])
	s.Equal([]string{"failed"}, activityTypes(s.activityOf(s.TokenB, idAgent)))
	s.Equal([]string{"done", "failed", "started"}, activityTypes(s.activityOf(s.AdminToken, idAgent)))
}

func (s *AgentFleetSuite) TestActivityHidesChatsAlsoFromTheirOwner() {
	idAgent := s.newAgent("activity chat", s.IdProjectA)
	idRun := s.newChat(idAgent, ptr(s.IdProjectA), "queued")
	s.newTask(idRun, idAgent, "chat", "active")
	s.transition(idRun, "queued", "in_progress")

	s.Empty(s.activityOf(s.TokenA, idAgent))
	s.Empty(s.activityOf(s.AdminToken, idAgent))
}

func (s *AgentFleetSuite) TestActivityLeavesOutTechnicalEvents() {
	idAgent := s.newAgent("activity technical", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "activity technical")
	idRun := s.newIssueRun(idAgent, iss, "queued")
	s.newTask(idRun, idAgent, "pickup", "completed")
	s.transition(idRun, "queued", "in_progress")
	s.transitionAs(idRun, "in_progress", "in_progress", "agent", nil, "complete_stage:output_submitted")
	s.newTask(idRun, idAgent, "brainstorming", "completed")
	s.Require().NoError(injector.GetAgentRunRepository().InsertEvent(context.Background(), idRun, "in_progress", "in_progress",
		"system", nil, "model_fallback", map[string]string{}))
	s.transitionAs(idRun, "in_progress", "in_progress", "agent", nil, "complete_stage:no_action_needed")

	items := s.activityOf(s.TokenA, idAgent)

	s.Equal([]string{"stage_completed", "started"}, activityTypes(items))
	s.Equal("brainstorming", *items[0].Stage)
}

func (s *AgentFleetSuite) TestActivityPagesNeitherSkipNorRepeatEvents() {
	idAgent := s.newAgent("activity pages", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "activity pages")
	idRun := s.newIssueRun(idAgent, iss, "in_progress")
	s.newTask(idRun, idAgent, "design", "completed")
	for range 3 {
		s.transitionAs(idRun, "in_progress", "awaiting_approval", "agent", nil, "complete_stage:output_submitted")
		s.transitionAs(idRun, "awaiting_approval", "in_progress", "user", &s.MemberA.IdUser, "approved")
	}
	all := s.activityOf(s.TokenA, idAgent)
	s.Require().Len(all, 6)

	query := fmt.Sprintf("limit=2&idUserAgent=%d", idAgent)
	page := s.activityPage(s.TokenA, query)
	collected := page.Items
	s.transition(idRun, "in_progress", "failed")
	for range 2 {
		s.Require().NotNil(page.NextCursor)
		page = s.activityPage(s.TokenA, query+"&cursor="+url.QueryEscape(*page.NextCursor))
		collected = append(collected, page.Items...)
	}

	s.Nil(page.NextCursor)
	s.Equal(all, collected)
	s.True(slices.IsSortedFunc(all, func(a, b *model.AgentActivityItem) int { return int(b.IdEvent - a.IdEvent) }))
}

func (s *AgentFleetSuite) TestActivityKeepsTheHistoryOfTheAgentThatHandedOver() {
	idFirst := s.newAgent("activity first", s.IdProjectA)
	idSecond := s.newAgent("activity second", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idFirst, "activity handover")
	idRun := s.newIssueRun(idFirst, iss, "queued")
	s.newTask(idRun, idFirst, "design", "failed")
	s.transition(idRun, "queued", "in_progress")
	s.transition(idRun, "in_progress", "failed")
	s.transitionAs(idRun, "failed", "queued", "agent", &idFirst, "agent assigned")
	_, err := injector.GetAgentRunRepository().ReassignAgent(context.Background(), idRun, idSecond)
	s.Require().NoError(err)

	queued := s.activityOf(s.TokenA, idSecond)
	s.Equal([]string{"queued"}, activityTypes(queued))
	s.Nil(queued[0].Stage)
	s.Equal(&idFirst, queued[0].IdUser)

	s.exec("INSERT INTO agent.task (id_run, id_user_agent, stage, attempt_no) VALUES ($1, $2, 'design', 2)", idRun, idSecond)
	s.transition(idRun, "queued", "in_progress")

	s.Equal([]string{"failed", "started"}, activityTypes(s.activityOf(s.TokenA, idFirst)))
	ofSecond := s.activityOf(s.TokenA, idSecond)
	s.Equal([]string{"started", "queued"}, activityTypes(ofSecond))
	s.Equal("design", *ofSecond[0].Stage)
	s.Nil(ofSecond[1].Stage)
	s.Equal(queued[0], ofSecond[1])
}

func (s *AgentFleetSuite) TestActivityDoesNotTellTheErrorOfARun() {
	idAgent := s.newAgent("activity error", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "activity error")
	idRun := s.newIssueRun(idAgent, iss, "in_progress")
	s.newTask(idRun, idAgent, "design", "failed")
	s.transitionAs(idRun, "in_progress", "failed", "system", nil, "secret gateway detail")

	res := Request(s.T(), s.App, "GET", fmt.Sprintf("%s?idUserAgent=%d", activityURL, idAgent), "", s.TokenA)
	body := readBody(s.T(), res)

	s.Contains(body, `"type":"failed"`)
	s.NotContains(body, "secret gateway detail")
}

func (s *AgentFleetSuite) TestActivityWithoutEventsIsAnEmptyList() {
	idAgent := s.newAgent("activity none", s.IdProjectA)
	tokenWithoutProjects := createUserAsAdmin(s.T(), s.App, s.AdminToken,
		`{"name":"fleet outsider","email":"fleet-outsider@test.sk","password":"kreslo"}`)

	res := Request(s.T(), s.App, "GET", fmt.Sprintf("%s?idUserAgent=%d", activityURL, idAgent), "", s.TokenA)
	s.JSONEq(`{"items":[],"nextCursor":null}`, readBody(s.T(), res))
	res = Request(s.T(), s.App, "GET", activityURL, "", tokenWithoutProjects)
	s.JSONEq(`{"items":[],"nextCursor":null}`, readBody(s.T(), res))
}

func (s *AgentFleetSuite) TestActivityRefusesAnInvalidQuery() {
	for _, query := range []string{
		"?cursor=nonsense", "?cursor=LTE=", "?idUserAgent=abc", "?idUserAgent=0", "?limit=0", "?limit=101", "?limit=abc",
	} {
		s.Equal(http.StatusBadRequest, s.activityStatus(query), query)
	}
	s.Equal(http.StatusOK, s.activityStatus(""))
	s.Equal(http.StatusOK, s.activityStatus("?limit=1"))
	res := Request(s.T(), s.App, "GET", activityURL, "", "")
	s.Equal(http.StatusUnauthorized, res.StatusCode)
}
