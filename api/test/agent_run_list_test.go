package test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/agent"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

const runListURL = "/api/private/agent/runs"

func (s *AgentFleetSuite) runPage(token, query string) model.AgentRunPageRes {
	s.T().Helper()
	res := Request(s.T(), s.App, "GET", runListURL+"?"+query, "", token)
	body := readBody(s.T(), res)
	s.Require().Equal(http.StatusOK, res.StatusCode, body)
	var page model.AgentRunPageRes
	s.Require().NoError(json.Unmarshal([]byte(body), &page))
	s.Require().NotNil(page.Items)
	return page
}

func idsOfRuns(items []*model.AgentRunListItem) []int64 {
	ids := []int64{}
	for _, item := range items {
		ids = append(ids, item.IdRun)
	}
	return ids
}

// runIds lists the runs of the agent the query selects, all on one page.
func (s *AgentFleetSuite) runIds(token string, idAgent int64, query string) []int64 {
	s.T().Helper()
	return idsOfRuns(s.runPage(token, fmt.Sprintf("limit=100&idUserAgent=%d&%s", idAgent, query)).Items)
}

func (s *AgentFleetSuite) runStatus(query, token string) int {
	s.T().Helper()
	res := Request(s.T(), s.App, "GET", runListURL+query, "", token)
	readBody(s.T(), res)
	return res.StatusCode
}

// newIssueRunIn gives the agent a new issue with a run in the phase.
func (s *AgentFleetSuite) newIssueRunIn(idAgent, idProject int64, phase, title string) int64 {
	s.T().Helper()
	return s.newIssueRun(idAgent, s.newIssue(idProject, idAgent, title), phase)
}

func (s *AgentFleetSuite) finishedAt(idRun int64, at string) {
	s.T().Helper()
	s.exec("UPDATE agent.run SET finished_at = $2::timestamptz WHERE id_run = $1", idRun, at)
}

// newReportRun creates a conversation of MemberA about a report another user wrote.
func (s *AgentFleetSuite) newReportRun(idAgent, idProject, idCreator int64, isShared bool, phase string) (idRun, idReport int64) {
	s.T().Helper()
	idRun = s.newChat(idAgent, &idProject, phase)
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(), `
		INSERT INTO issues.report (id_project, name, definition, create_by, is_shared) VALUES ($1, 'run list report', '{}', $2, $3)
		RETURNING id_report`, idProject, idCreator, isShared).Scan(&idReport))
	s.exec("UPDATE agent.run SET kind = 'report' WHERE id_run = $1", idRun)
	s.exec("UPDATE agent.conversation SET id_report = $2, title = 'run list request' WHERE id_run = $1", idRun, idReport)
	return idRun, idReport
}

func (s *AgentFleetSuite) removeMember(idProject, idUser int64) {
	s.T().Helper()
	res := Request(s.T(), s.App, "DELETE", fmt.Sprintf("/api/private/project/%d/member/user/%d", idProject, idUser), "", s.AdminToken)
	s.Require().Equal(http.StatusOK, res.StatusCode, readBody(s.T(), res))
}

func (s *AgentFleetSuite) bindRunToken(idRun int64) string {
	s.T().Helper()
	runToken, hash, err := agent.MintRunToken()
	s.Require().NoError(err)
	s.Require().NoError(injector.GetAgentRunRepository().SetRunToken(context.Background(), idRun, hash, time.Now().Add(time.Hour)))
	return runToken
}

func (s *AgentFleetSuite) TestRunListShowsRunsOfOwnProjects() {
	idAgent := s.newAgent("runs projects", s.IdProjectA, s.IdProjectB)
	inA := s.newIssueRunIn(idAgent, s.IdProjectA, "queued", "runs in a")
	inB := s.newIssueRunIn(idAgent, s.IdProjectB, "awaiting_input", "runs in b")
	idRelease := s.newRelease("runs release")
	ofRelease := s.newReleaseRun(idAgent, idRelease, "queued")
	outsider := createUserAsAdmin(s.T(), s.App, s.AdminToken,
		`{"name":"fleet runs outsider","email":"fleet-runs-outsider@test.sk","password":"kreslo"}`)

	s.Equal([]int64{ofRelease, inA}, s.runIds(s.TokenA, idAgent, ""))
	s.Equal([]int64{inB}, s.runIds(s.TokenB, idAgent, ""))
	s.Equal([]int64{ofRelease, inA, inB}, s.runIds(s.AdminToken, idAgent, ""))
	res := Request(s.T(), s.App, "GET", runListURL, "", outsider)
	s.JSONEq(`{"items":[],"nextCursor":null}`, readBody(s.T(), res))
	release := s.runPage(s.TokenA, fmt.Sprintf("idUserAgent=%d", idAgent)).Items[0]
	s.Equal(&idRelease, release.IdRelease)
	s.Equal(ptr("runs release"), release.ReleaseName)
	s.Nil(release.IdIssuePublic)
}

func (s *AgentFleetSuite) TestRunListRow() {
	idAgent := s.newAgent("runs row", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "runs row")
	idRun := s.newIssueRun(idAgent, iss, "in_progress")
	idDesign := s.newTask(idRun, idAgent, "design", "completed")
	s.exec(`UPDATE agent.task SET started_at = '2026-12-30T10:00:00Z', finished_at = '2026-12-30T10:05:00Z', cost_usd = 1.5
		WHERE id_task = $1`, idDesign)
	idTask := s.newTask(idRun, idAgent, "implementation", "active")
	s.exec("UPDATE agent.task SET started_at = now() - interval '6 minutes', cost_usd = 0.25, cost_estimated = true WHERE id_task = $1", idTask)

	items := s.runPage(s.TokenA, fmt.Sprintf("idUserAgent=%d", idAgent)).Items

	s.Require().Len(items, 1)
	item := *items[0]
	s.NotNil(item.RunningSince)
	s.False(item.CreatedAt.IsZero())
	s.Contains(item.Stages, model.AgentRunStage{Stage: "design", Status: "done"})
	s.Contains(item.Stages, model.AgentRunStage{Stage: "implementation", Status: "active"})
	s.Equal(model.AgentRunListItem{
		IdRun: idRun, Kind: "issue", State: "working", IdUserAgent: idAgent, IdProject: ptr(s.IdProjectA),
		IdIssuePublic: ptr(iss.IdIssuePublic), IssueTitle: ptr("runs row"), Stage: "implementation", Stages: item.Stages,
		ElapsedMs: 5 * 60000, RunningSince: item.RunningSince, IsStale: true, CostUsd: ptr(1.75), IsCostEstimated: true,
		CreatedAt: item.CreatedAt,
	}, item)
}

func (s *AgentFleetSuite) TestRunListKeepsAnApprovedDesignDone() {
	idAgent := s.newAgent("runs approved", s.IdProjectA)
	idRun := s.newIssueRunIn(idAgent, s.IdProjectA, "awaiting_approval", "runs approved")
	s.newTask(idRun, idAgent, "design", "completed")
	s.transitionAs(idRun, "awaiting_approval", "in_progress", "user", &s.MemberA.IdUser, "approved")
	s.newTask(idRun, idAgent, "implementation_plan", "completed")
	s.transitionAs(idRun, "in_progress", "awaiting_approval", "agent", nil, "complete_stage:output_submitted")

	item := s.runPage(s.TokenA, fmt.Sprintf("idUserAgent=%d", idAgent)).Items[0]

	s.Contains(item.Stages, model.AgentRunStage{Stage: "design", Status: "done"})
	s.Contains(item.Stages, model.AgentRunStage{Stage: "implementation_plan", Status: "awaiting_approval"})
}

func (s *AgentFleetSuite) TestRunListShowsAParkedAndAClosedRun() {
	idAgent := s.newAgent("runs parked", s.IdProjectA)
	parked := s.newIssue(s.IdProjectA, idAgent, "runs parked")
	idParked := s.newIssueRun(idAgent, parked, "awaiting_input")
	s.assign(parked, s.MemberA.IdUser)
	closed := s.newIssue(s.IdProjectA, idAgent, "runs closed")
	idClosed := s.newIssueRun(idAgent, closed, "awaiting_input")
	s.closeIssue(closed)

	items := s.runPage(s.TokenA, fmt.Sprintf("idUserAgent=%d", idAgent)).Items

	s.Equal([]int64{idParked, idClosed}, idsOfRuns(items))
	s.Equal("paused", items[0].State)
	s.Equal("closed", items[1].State)
}

func (s *AgentFleetSuite) TestMemberDoesNotSeeAForeignChatRun() {
	idAgent := s.newAgent("runs chat", s.IdProjectA)
	idRun := s.newChat(idAgent, ptr(s.IdProjectA), "in_progress")
	s.exec("UPDATE agent.conversation SET title = 'runs chat title' WHERE id_run = $1", idRun)
	idTask := s.newTask(idRun, idAgent, "chat", "active")
	runToken := s.bindRunToken(idRun)

	items := s.runPage(s.TokenA, fmt.Sprintf("idUserAgent=%d", idAgent)).Items
	s.Require().Len(items, 1)
	s.Equal("working", items[0].State)
	s.Equal(ptr("runs chat title"), items[0].ConversationTitle)
	s.NotNil(items[0].IdConversation)
	s.Equal("chat", items[0].Stage)
	s.Empty(s.runIds(s.AdminToken, idAgent, ""))
	s.Equal(http.StatusForbidden, s.runStatus("", runToken))

	s.exec("UPDATE agent.task SET status = 'completed', finished_at = now() WHERE id_task = $1", idTask)
	s.transition(idRun, "in_progress", "awaiting_input")
	s.Empty(s.runIds(s.TokenA, idAgent, ""), "the agent does not answer")
	s.Equal([]int64{idRun}, s.runIds(s.TokenA, idAgent, "view=finished&state=answered"))
	s.Empty(s.runIds(s.AdminToken, idAgent, "view=finished"))
	s.transition(idRun, "awaiting_input", "cancelled")
	s.Equal([]int64{idRun}, s.runIds(s.TokenA, idAgent, "view=finished"))
	s.Empty(s.runIds(s.AdminToken, idAgent, "view=finished"))
}

func (s *AgentFleetSuite) TestReportRunNamesOnlyAReportItsOwnerSees() {
	idAgent := s.newAgent("runs report", s.IdProjectA)
	idRun, idReport := s.newReportRun(idAgent, s.IdProjectA, s.idAdmin(), true, "in_progress")
	idTask := s.newTask(idRun, idAgent, "report", "active")
	query := fmt.Sprintf("idUserAgent=%d", idAgent)
	s.Equal(http.StatusForbidden, s.runStatus("", s.bindRunToken(idRun)))

	item := s.runPage(s.TokenA, query).Items[0]
	s.Equal("report", item.Kind)
	s.Equal(&idReport, item.IdReport)
	s.Equal(ptr("run list report"), item.ReportName)
	s.NotNil(item.IdConversation)
	s.Empty(s.runIds(s.AdminToken, idAgent, ""), "the author of the report does not own the conversation")

	s.exec("UPDATE issues.report SET is_shared = false WHERE id_report = $1", idReport)
	item = s.runPage(s.TokenA, query).Items[0]
	s.Nil(item.IdReport)
	s.Nil(item.ReportName)
	s.Nil(item.IdConversation)
	s.Equal(ptr("run list request"), item.ConversationTitle)

	s.exec("UPDATE agent.task SET status = 'completed', finished_at = now() WHERE id_task = $1", idTask)
	s.transition(idRun, "in_progress", "awaiting_input")
	s.Empty(s.runIds(s.TokenA, idAgent, ""))
	s.Equal([]int64{idRun}, s.runIds(s.TokenA, idAgent, "view=finished&kind=report"))
}

func (s *AgentFleetSuite) TestAnsweredChatIsFinishedSinceItsLastAnswer() {
	idAgent := s.newAgent("runs answered", s.IdProjectA)
	idChat := s.newChat(idAgent, ptr(s.IdProjectA), "queued")
	s.Equal([]int64{idChat}, s.runIds(s.TokenA, idAgent, "state=queued"), "the first message waits for the agent")
	for range 2 {
		s.transition(idChat, "queued", "in_progress")
		s.transition(idChat, "in_progress", "awaiting_input")
		s.transition(idChat, "awaiting_input", "queued")
	}
	s.transition(idChat, "queued", "awaiting_input")
	s.exec(`UPDATE agent.run_event e SET created_at = '2026-12-30T10:00:00Z'::timestamptz + interval '1 hour' * n.position
		FROM (SELECT id_event, row_number() OVER (ORDER BY id_event) AS position FROM agent.run_event WHERE id_run = $1) n
		WHERE n.id_event = e.id_event`, idChat)
	older := s.newIssueRunIn(idAgent, s.IdProjectA, "done", "runs answered older")
	newer := s.newIssueRunIn(idAgent, s.IdProjectA, "failed", "runs answered newer")
	waiting := s.newIssueRunIn(idAgent, s.IdProjectA, "awaiting_input", "runs answered waiting")
	s.finishedAt(older, "2026-12-30T16:59:59Z")
	s.finishedAt(newer, "2026-12-30T17:00:01Z")

	items := s.allPages(s.TokenA, fmt.Sprintf("view=finished&limit=1&idUserAgent=%d", idAgent))

	s.Equal([]int64{newer, idChat, older}, idsOfRuns(items))
	s.Equal("answered", items[1].State)
	s.True(items[1].IsFinished)
	s.Equal("2026-12-30T17:00:00Z", items[1].FinishedAt.UTC().Format(time.RFC3339))
	s.Equal([]int64{waiting}, s.runIds(s.TokenA, idAgent, ""), "a task that waits for an answer stays active")
	s.Equal([]int64{older}, s.runIds(s.TokenA, idAgent, "view=finished&state=done"))
}

func (s *AgentFleetSuite) TestReportRunHidesTheReportOfAProjectItsOwnerLeft() {
	idAgent := s.newAgent("runs left report", s.IdProjectB)
	s.addMember(s.IdProjectB, s.MemberA.IdUser)
	idRun, _ := s.newReportRun(idAgent, s.IdProjectB, s.MemberA.IdUser, true, "in_progress")
	s.removeMember(s.IdProjectB, s.MemberA.IdUser)
	s.newTask(idRun, idAgent, "report", "active")

	items := s.runPage(s.TokenA, fmt.Sprintf("idUserAgent=%d&idProject=%d", idAgent, s.IdProjectB)).Items

	s.Equal([]int64{idRun}, idsOfRuns(items), "the owner keeps the conversation")
	s.Nil(items[0].ReportName)
	s.Empty(s.runIds(s.TokenB, idAgent, fmt.Sprintf("idProject=%d", s.IdProjectB)))
}

// allPages follows the cursor to the end.
func (s *AgentFleetSuite) allPages(token, query string) []*model.AgentRunListItem {
	s.T().Helper()
	items := []*model.AgentRunListItem{}
	next := query
	for range 20 {
		page := s.runPage(token, next)
		items = append(items, page.Items...)
		if page.NextCursor == nil {
			return items
		}
		next = query + "&cursor=" + url.QueryEscape(*page.NextCursor)
	}
	s.FailNow("the list does not end")
	return nil
}

func (s *AgentFleetSuite) TestActiveRunListPagesFromTheNewestRun() {
	idAgent := s.newAgent("runs pages", s.IdProjectA)
	idsRun := []int64{}
	for i := range 5 {
		idsRun = append(idsRun, s.newIssueRunIn(idAgent, s.IdProjectA, "queued", fmt.Sprintf("runs page %d", i)))
	}
	slices.Reverse(idsRun)
	query := fmt.Sprintf("limit=2&idUserAgent=%d", idAgent)

	s.Equal(idsRun, idsOfRuns(s.allPages(s.TokenA, query)))

	first := s.runPage(s.TokenA, query)
	s.newIssueRunIn(idAgent, s.IdProjectA, "queued", "runs page new")
	second := s.runPage(s.TokenA, query+"&cursor="+url.QueryEscape(*first.NextCursor))
	s.Equal(idsRun[2:4], idsOfRuns(second.Items))
	exact := s.runPage(s.TokenA, fmt.Sprintf("limit=6&idUserAgent=%d", idAgent))
	s.Len(exact.Items, 6)
	s.Nil(exact.NextCursor)
}

func (s *AgentFleetSuite) TestActiveRunListIsGroupedByTheState() {
	idAgent := s.newAgent("runs groups", s.IdProjectA)
	working := func(title string) int64 {
		idRun := s.newIssueRunIn(idAgent, s.IdProjectA, "in_progress", title)
		s.newTask(idRun, idAgent, "design", "active")
		return idRun
	}
	oldWorking := working("runs group old working")
	closed := s.newIssue(s.IdProjectA, idAgent, "runs group closed")
	idClosed := s.newIssueRun(idAgent, closed, "awaiting_input")
	s.closeIssue(closed)
	parked := s.newIssue(s.IdProjectA, idAgent, "runs group parked")
	idParked := s.newIssueRun(idAgent, parked, "awaiting_input")
	s.assign(parked, s.MemberA.IdUser)
	queued := s.newIssueRunIn(idAgent, s.IdProjectA, "queued", "runs group queued")
	newWorking := working("runs group new working")
	answer := s.newIssueRunIn(idAgent, s.IdProjectA, "awaiting_input", "runs group answer")
	merge := s.newIssueRunIn(idAgent, s.IdProjectA, "pr_open", "runs group merge")
	want := []int64{newWorking, oldWorking, queued, merge, answer, idParked, idClosed}

	for _, limit := range []int{1, 2, 3, 100} {
		s.Equal(want, idsOfRuns(s.allPages(s.TokenA, fmt.Sprintf("limit=%d&idUserAgent=%d", limit, idAgent))), limit)
	}
}

func (s *AgentFleetSuite) TestFinishedRunListIsOrderedByTheEnd() {
	idAgent := s.newAgent("runs finished", s.IdProjectA)
	run := func(title, phase string, at *string) int64 {
		idRun := s.newIssueRunIn(idAgent, s.IdProjectA, phase, title)
		if at != nil {
			s.finishedAt(idRun, *at)
		}
		return idRun
	}
	resumed := run("runs resumed", "failed", ptr("2026-12-30T12:00:00.5004Z"))
	sameLow := run("runs same low", "done", ptr("2026-12-30T11:00:00.123999Z"))
	sameHigh := run("runs same high", "done", ptr("2026-12-30T11:00:00.123001Z"))
	older := run("runs older", "cancelled", ptr("2026-12-30T10:00:00Z"))
	withoutEnd := run("runs without end", "cancelled", nil)
	s.exec("UPDATE agent.run SET created_at = '2026-12-30T10:30:00Z' WHERE id_run = $1", withoutEnd)
	s.newIssueRunIn(idAgent, s.IdProjectA, "queued", "runs still active")
	want := []int64{resumed, sameHigh, sameLow, withoutEnd, older}

	for _, limit := range []int{1, 2, 100} {
		s.Equal(want, idsOfRuns(s.allPages(s.TokenA, fmt.Sprintf("view=finished&limit=%d&idUserAgent=%d", limit, idAgent))), limit)
	}
	items := s.runPage(s.TokenA, fmt.Sprintf("view=finished&idUserAgent=%d", idAgent)).Items
	s.True(items[0].IsFinished)
	s.Equal("failed", items[0].State)
	s.Equal("2026-12-30T12:00:00.5Z", items[0].FinishedAt.UTC().Format(time.RFC3339Nano))
	s.Equal("2026-12-30T10:30:00Z", items[3].FinishedAt.UTC().Format(time.RFC3339Nano))
}

func (s *AgentFleetSuite) TestFinishedRunListTellsAClosedPullRequest() {
	idAgent := s.newAgent("runs pr closed", s.IdProjectA)
	idRun := s.newIssueRunIn(idAgent, s.IdProjectA, "pr_open", "runs pr closed")
	s.transition(idRun, "pr_open", "failed")

	item := s.runPage(s.TokenA, fmt.Sprintf("view=finished&idUserAgent=%d", idAgent)).Items[0]

	s.Equal("failed", item.State)
	s.Equal(ptr("pr_closed"), item.WaitReason)
}

func (s *AgentFleetSuite) TestRunListFilters() {
	idAgent := s.newAgent("runs filter", s.IdProjectA, s.IdProjectB)
	other := s.newAgent("runs filter other", s.IdProjectA)
	queuedA := s.newIssueRunIn(idAgent, s.IdProjectA, "queued", "runs filter queued")
	waitingB := s.newIssueRunIn(idAgent, s.IdProjectB, "awaiting_input", "runs filter waiting")
	workingA := s.newIssueRunIn(idAgent, s.IdProjectA, "in_progress", "runs filter working")
	s.newTask(workingA, other, "design", "active")
	releaseA := s.newReleaseRun(idAgent, s.newRelease("runs filter"), "queued")
	doneA := s.newIssueRunIn(idAgent, s.IdProjectA, "done", "runs filter done")
	failedB := s.newIssueRunIn(idAgent, s.IdProjectB, "failed", "runs filter failed")
	for i, idRun := range []int64{doneA, failedB} {
		s.finishedAt(idRun, fmt.Sprintf("2026-12-30T1%d:00:00Z", i))
	}
	ofProject := func(idProject int64) string { return fmt.Sprintf("&idProject=%d", idProject) }

	for query, want := range map[string][]int64{
		"":                        {releaseA, queuedA, waitingB},
		"state=queued":            {releaseA, queuedA},
		"state=waiting":           {waitingB},
		"state=closed":            {},
		"kind=release_notes":      {releaseA},
		"kind=issue":              {queuedA, waitingB},
		"kind=chat":               {},
		ofProject(s.IdProjectB):   {waitingB},
		"state=queued&kind=issue": {queuedA},
		"state=waiting" + ofProject(s.IdProjectA): {},
		"view=finished":                                      {failedB, doneA},
		"view=finished&state=done":                           {doneA},
		"view=finished&state=cancelled":                      {},
		"view=finished&kind=issue":                           {failedB, doneA},
		"view=finished&kind=release_notes":                   {},
		"view=finished" + ofProject(s.IdProjectB):            {failedB},
		"view=finished&state=done" + ofProject(s.IdProjectB): {},
	} {
		s.Equal(want, s.runIds(s.AdminToken, idAgent, query), query)
	}
	s.Equal([]int64{workingA}, s.runIds(s.AdminToken, other, "state=working"), "the agent that executes the run")
	s.Equal([]int64{releaseA, queuedA}, idsOfRuns(s.allPages(s.AdminToken, fmt.Sprintf("limit=1&state=queued&idUserAgent=%d", idAgent))))
	s.Equal([]int64{failedB, doneA}, idsOfRuns(s.allPages(s.AdminToken, fmt.Sprintf("view=finished&limit=1&idUserAgent=%d", idAgent))))
	s.Empty(s.runIds(s.TokenA, idAgent, ofProject(s.IdProjectB)[1:]), "an invisible project looks like an empty one")
	s.Empty(s.runIds(s.TokenA, idAgent, "view=finished"+ofProject(s.IdProjectB)))
}

func (s *AgentFleetSuite) TestRunListFiltersNeverReturnAForeignPrivateRun() {
	idChatAgent := s.newAgent("runs filter chat", s.IdProjectA)
	idChat := s.newChat(idChatAgent, ptr(s.IdProjectA), "in_progress")
	s.newTask(idChat, idChatAgent, "chat", "active")
	idReportAgent := s.newAgent("runs filter report", s.IdProjectA)
	idReport, _ := s.newReportRun(idReportAgent, s.IdProjectA, s.MemberA.IdUser, true, "in_progress")
	s.newTask(idReport, idReportAgent, "report", "active")

	for _, private := range []struct {
		idAgent, idRun int64
		kind           string
	}{{idChatAgent, idChat, "chat"}, {idReportAgent, idReport, "report"}} {
		for _, query := range []string{"", "kind=" + private.kind, "state=working", fmt.Sprintf("idProject=%d", s.IdProjectA)} {
			s.Equal([]int64{private.idRun}, s.runIds(s.TokenA, private.idAgent, query), query)
			s.Empty(s.runIds(s.AdminToken, private.idAgent, query), query)
		}
		s.transition(private.idRun, "in_progress", "cancelled")
		for _, query := range []string{"view=finished", "view=finished&state=cancelled&kind=" + private.kind} {
			s.Equal([]int64{private.idRun}, s.runIds(s.TokenA, private.idAgent, query), query)
			s.Empty(s.runIds(s.AdminToken, private.idAgent, query), query)
		}
	}
}

func (s *AgentFleetSuite) TestRunListRefusesAnInvalidQuery() {
	encode := func(cursor string) string { return base64.URLEncoding.EncodeToString([]byte(cursor)) }
	idAgent := s.newAgent("runs invalid", s.IdProjectA)
	for i := range 2 {
		s.newIssueRunIn(idAgent, s.IdProjectA, "queued", fmt.Sprintf("runs invalid %d", i))
		s.newIssueRunIn(idAgent, s.IdProjectA, "done", fmt.Sprintf("runs invalid done %d", i))
	}
	active := url.QueryEscape(*s.runPage(s.TokenA, "limit=1").NextCursor)
	finished := url.QueryEscape(*s.runPage(s.TokenA, "limit=1&view=finished").NextCursor)
	s.Equal(http.StatusOK, s.runStatus("?cursor="+active, s.TokenA))
	s.Equal(http.StatusOK, s.runStatus("?view=finished&cursor="+finished, s.TokenA))

	for _, query := range []string{
		"?view=queued", "?limit=0", "?limit=101", "?limit=abc", "?idUserAgent=0", "?idUserAgent=abc", "?idProject=-1",
		"?kind=pull_request", "?state=done", "?state=answered", "?state=nonsense", "?view=finished&state=waiting",
		"?cursor=nonsense", "?cursor=" + encode("queued:-1"), "?cursor=" + encode("done:1"), "?cursor=" + encode("1"), "?view=finished&cursor=" + encode("abc:1"),
		"?view=finished&cursor=" + active, "?cursor=" + finished,
	} {
		s.Equal(http.StatusBadRequest, s.runStatus(query, s.TokenA), query)
	}
	s.Equal(http.StatusUnauthorized, s.runStatus("", ""))
}
