package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify/notifytest"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/pressly/goose/v3"
)

const (
	conversationUrl           = "/api/private/agent/conversation"
	editorDefinition          = `{"v":1,"filters":[],"blocks":[{"id":"n","type":"number","title":"In the editor","w":4,"query":{"entity":"issue","measure":{"op":"count"}}}]}`
	draftedDefinition         = `{"v":1,"filters":[],"blocks":[{"id":"n","type":"number","title":"Drafted","w":6,"query":{"entity":"issue","measure":{"op":"count"}}}]}`
	reportReplyBody           = `{"outcome":"output_submitted","messageKind":"report_reply","message":"Which period?"}`
	reportDraftBody           = `{"outcome":"output_submitted","messageKind":"report_draft","message":"Here it is.","definition":` + draftedDefinition + `}`
	migrationBeforeReportChat = 20261229120000
)

// call sends a request and decodes the answer into out when it is not nil.
func (s *AgentConversationDispatchSuite) call(status int, token, method, url, body string, out any) string {
	s.T().Helper()
	res := Request(s.T(), s.App, method, url, body, token)
	raw := readBody(s.T(), res)
	s.Require().Equal(status, res.StatusCode, raw)
	if out != nil {
		s.Require().NoError(json.Unmarshal([]byte(raw), out))
	}
	return raw
}

func (s *AgentConversationDispatchSuite) callCode(status int, code, token, method, url, body string) {
	s.T().Helper()
	var failure struct {
		Code string `json:"code"`
	}
	raw := s.call(status, token, method, url, body, &failure)
	s.Require().Equal(code, failure.Code, raw)
}

func (s *AgentConversationDispatchSuite) newReport(token string, idProject int64, name string, isShared bool) *model.Report {
	s.T().Helper()
	report := &model.Report{}
	s.call(http.StatusCreated, token, "POST", reportUrl,
		fmt.Sprintf(`{"idProject":%d,"name":%q,"description":"","isShared":%t,"definition":%s}`, idProject, name, isShared, simpleDefinition), report)
	s.T().Cleanup(func() {
		_, _ = s.App.Pool.Exec(context.Background(), `DELETE FROM issues.report WHERE id_report = $1`, report.IdReport)
	})
	return report
}

// newReportChat starts a conversation of the token's user about the report.
func (s *AgentConversationDispatchSuite) newReportChat(token string, report *model.Report) *model.AgentConversation {
	s.T().Helper()
	conv := &model.AgentConversation{}
	s.call(http.StatusOK, token, "POST", conversationUrl, fmt.Sprintf(`{"idUserAgent":%d,"idReport":%d}`, s.Agent, report.IdReport), conv)
	return conv
}

func reportConversationUrl(report *model.Report) string {
	return fmt.Sprintf("%s/%d/conversation", reportUrl, report.IdReport)
}

func conversationPath(conv *model.AgentConversation, path string) string {
	return fmt.Sprintf("%s/%d%s", conversationUrl, conv.IdConversation, path)
}

func editorContent(definition string) string {
	return fmt.Sprintf(`"definition":%s,"reportUpdateAt":"2026-12-01T10:00:00.123456Z"`, definition)
}

func (s *AgentConversationDispatchSuite) postReport(conv *model.AgentConversation, token, text, definition string) *model.AgentConversationMessage {
	s.T().Helper()
	message := &model.AgentConversationMessage{}
	s.call(http.StatusOK, token, "POST", conversationPath(conv, "/message"), fmt.Sprintf(`{"message":%q,%s}`, text, editorContent(definition)), message)
	return message
}

type reportEvent struct {
	*chatEvent
	report struct {
		IdReport   int64           `json:"idReport"`
		Name       string          `json:"name"`
		Definition json.RawMessage `json:"definition"`
	}
}

func (s *AgentConversationDispatchSuite) nextReportEvent() *reportEvent {
	s.T().Helper()
	event := &reportEvent{chatEvent: s.nextEvent()}
	bundle := event.raw["payload"].(map[string]any)["contextBundle"].(map[string]any)
	encoded, err := json.Marshal(bundle["report"])
	s.Require().NoError(err)
	s.Require().NoError(json.Unmarshal(encoded, &event.report))
	return event
}

func (s *AgentConversationDispatchSuite) startReportTurn(conv *model.AgentConversation, text string) *reportEvent {
	s.T().Helper()
	s.postReport(conv, s.OwnerToken, text, editorDefinition)
	s.tick()
	return s.nextReportEvent()
}

func (s *AgentConversationDispatchSuite) completeUrl(event *reportEvent) string {
	return fmt.Sprintf("/api/private/agent/task/%d/complete", event.Payload.IdTask)
}

// definitions lists the title of the first block of every message that still holds a definition.
func (s *AgentConversationDispatchSuite) definitions(conv *model.AgentConversation) []string {
	s.T().Helper()
	titles := []string{}
	for _, message := range s.messages(conv) {
		if message.Definition == nil {
			continue
		}
		var definition struct {
			Blocks []struct {
				Title string `json:"title"`
			} `json:"blocks"`
		}
		s.Require().NoError(json.Unmarshal(message.Definition, &definition))
		titles = append(titles, message.Author+": "+definition.Blocks[0].Title)
	}
	return titles
}

func (s *AgentConversationDispatchSuite) TestReportChat_Create() {
	mine := s.newReport(s.OwnerToken, s.P1, "Mine", false)
	shared := s.newReport(s.OwnerToken, s.P1, "Shared", true)
	create := func(idReport int64, rest string) string {
		return fmt.Sprintf(`{"idUserAgent":%d,"idReport":%d%s}`, s.Agent, idReport, rest)
	}

	s.callCode(http.StatusNotFound, "NOT_FOUND", s.MemberToken, "POST", conversationUrl, create(mine.IdReport, ""))
	s.callCode(http.StatusNotFound, "NOT_FOUND", s.OwnerToken, "POST", conversationUrl, create(999999, ""))
	s.call(http.StatusForbidden, s.MemberToken, "POST", conversationUrl, create(shared.IdReport, ""), nil)
	s.call(http.StatusBadRequest, s.OwnerToken, "POST", conversationUrl, create(mine.IdReport, fmt.Sprintf(`,"idProject":%d`, s.P3)), nil)
	s.Equal("null", strings.TrimSpace(s.call(http.StatusOK, s.OwnerToken, "GET", reportConversationUrl(mine), "", nil)))

	conv := s.newReportChat(s.OwnerToken, mine)
	s.Equal(mine.IdReport, *conv.IdReport)
	s.Equal(s.P1, *conv.IdProject)
	s.callCode(http.StatusConflict, "AGENT_CONVERSATION_REPORT_EXISTS", s.OwnerToken, "POST", conversationUrl, create(mine.IdReport, ""))

	found := &model.AgentConversation{}
	s.call(http.StatusOK, s.OwnerToken, "GET", reportConversationUrl(mine), "", found)
	s.Equal(conv.IdConversation, found.IdConversation)
	s.call(http.StatusNotFound, s.MemberToken, "GET", reportConversationUrl(mine), "", nil)
	s.call(http.StatusForbidden, s.MemberToken, "GET", reportConversationUrl(shared), "", nil)

	detail := &model.AgentConversationDetail{}
	s.call(http.StatusOK, s.OwnerToken, "GET", conversationPath(conv, ""), "", detail)
	s.Equal(mine.IdReport, *detail.Conversation.IdReport)
}

func (s *AgentConversationDispatchSuite) TestReportChat_AgentOutsideTheProject() {
	outsider, _ := s.createAgent("report chat outsider", s.Gateway.URL)
	report := s.newReport(s.OwnerToken, s.P1, "Mine", false)
	s.callCode(http.StatusUnprocessableEntity, "AGENT_NOT_IN_PROJECT", s.OwnerToken, "POST", conversationUrl,
		fmt.Sprintf(`{"idUserAgent":%d,"idReport":%d}`, outsider, report.IdReport))
}

func (s *AgentConversationDispatchSuite) TestReportChat_MessageNeedsTheEditorContent() {
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Mine", false))
	url := conversationPath(conv, "/message")
	for _, body := range []string{
		`{"message":"x"}`,
		`{"message":"x","definition":` + editorDefinition + `}`,
		`{"message":"x","reportUpdateAt":"2026-12-01T10:00:00Z"}`,
	} {
		s.call(http.StatusBadRequest, s.OwnerToken, "POST", url, body, nil)
	}
	s.callCode(http.StatusBadRequest, "REPORT_DEFINITION_INVALID", s.OwnerToken, "POST", url, `{"message":"x",`+editorContent(`{"v":1}`)+`}`)
	s.callCode(http.StatusUnprocessableEntity, "REPORT_VERSION_UNSUPPORTED", s.OwnerToken, "POST", url, `{"message":"x",`+editorContent(`{"v":2,"filters":[],"blocks":[]}`)+`}`)
	s.Empty(s.messages(conv))

	message := s.postReport(conv, s.OwnerToken, "x", editorDefinition)
	s.JSONEq(editorDefinition, string(message.Definition))
	s.Require().NotNil(message.ReportUpdateAt)
	s.True(message.ReportUpdateAt.Equal(time.Date(2026, 12, 1, 10, 0, 0, 123456000, time.UTC)), message.ReportUpdateAt)

	for range 2 {
		s.callCode(http.StatusConflict, "AGENT_CONVERSATION_BUSY", s.OwnerToken, "POST", url, `{"message":"y",`+editorContent(editorDefinition)+`}`)
		s.tick()
	}
	s.Len(s.messages(conv), 1)

	chat := s.create(ptr(s.P1))
	s.call(http.StatusBadRequest, s.OwnerToken, "POST", conversationPath(chat, "/message"), `{"message":"x",`+editorContent(editorDefinition)+`}`, nil)
	s.call(http.StatusBadRequest, s.OwnerToken, "POST", conversationPath(chat, "/retry"), `{`+editorContent(editorDefinition)+`}`, nil)
}

func (s *AgentConversationDispatchSuite) TestReportChat_TurnCarriesTheReportAndTheEditor() {
	report := s.newReport(s.OwnerToken, s.P1, "Weekly", false)
	conv := s.newReportChat(s.OwnerToken, report)

	event := s.startReportTurn(conv, "add a chart")

	s.Equal(constants.StageReport, event.Payload.Stage)
	s.Equal(constants.RunKindReport, s.chatRun(conv).Kind)
	s.Empty(event.Payload.Repo)
	s.Equal(report.IdReport, event.report.IdReport)
	s.Equal("Weekly", event.report.Name)
	s.JSONEq(editorDefinition, string(event.report.Definition))
	s.Equal(s.P1, event.Payload.ContextBundle.Project.IdProject)
	s.Require().Len(event.Payload.ContextBundle.ReviewThread, 1)
	s.NotContains(string(event.Payload.ContextBundle.ReviewThread[0]), "definition")
	s.NotContains(string(event.Payload.ContextBundle.ReviewThread[0]), "reportUpdateAt")
	s.NotContains(event.raw["payload"].(map[string]any)["contextBundle"], "chat")
	s.Equal(http.StatusOK, s.status("GET", s.issuesURL(s.P1), "", event.Payload.RunToken))
	s.Equal(http.StatusForbidden, s.status("GET", s.issuesURL(s.P3), "", event.Payload.RunToken))
	s.Equal(http.StatusForbidden, s.status("GET", fmt.Sprintf("%s/%d", reportUrl, report.IdReport), "", event.Payload.RunToken))
}

func (s *AgentConversationDispatchSuite) TestReportChat_QuestionThenDraft() {
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	question := s.startReportTurn(conv, "a report please")
	s.complete(question.Payload.IdTask, reportReplyBody, question.Payload.RunToken)
	last := s.lastMessage(conv)
	s.Equal(constants.ConversationMessageText, last.Kind)
	s.Equal("Which period?", last.Body)
	s.Nil(last.Definition)
	s.Equal([]string{"user: In the editor"}, s.definitions(conv), "the content is not lost after a question")

	answer := s.startReportTurn(conv, "last month")
	s.Equal([]string{"a report please", "Which period?", "last month"}, bodies(answer.thread(s.T())))
	s.complete(answer.Payload.IdTask, reportDraftBody, answer.Payload.RunToken)
	last = s.lastMessage(conv)
	s.Equal(constants.ConversationMessageReportDraft, last.Kind)
	s.Equal("Here it is.", last.Body)
	s.JSONEq(draftedDefinition, string(last.Definition))
	s.Equal([]string{"user: In the editor", "agent: Drafted"}, s.definitions(conv))
	s.Equal(constants.PhaseAwaitingInput, s.chatRun(conv).Phase)

	s.postReport(conv, s.OwnerToken, "one more thing", editorDefinition)
	s.Equal([]string{"user: In the editor"}, s.definitions(conv), "a new message frees the older definitions")
}

func (s *AgentConversationDispatchSuite) TestReportChat_WrongResultLeavesTheTurnOpen() {
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	event := s.startReportTurn(conv, "a report please")
	url := s.completeUrl(event)

	raw := s.call(http.StatusBadRequest, event.Payload.RunToken, "POST", url,
		`{"outcome":"output_submitted","messageKind":"report_draft","message":"x","definition":{"v":1,"filters":[],"blocks":[{"id":"n","type":"nope"}]}}`, nil)
	s.Contains(raw, "blocks[0].type")
	for name, body := range map[string]string{
		"draft without a definition": `{"outcome":"output_submitted","messageKind":"report_draft","message":"x"}`,
		"reply with a definition":    `{"outcome":"output_submitted","messageKind":"report_reply","message":"x","definition":` + draftedDefinition + `}`,
		"draft without a message":    `{"outcome":"output_submitted","messageKind":"report_draft","definition":` + draftedDefinition + `}`,
		"chat reply":                 chatReplyBody,
	} {
		s.Equal(http.StatusBadRequest, s.status("POST", url, body, event.Payload.RunToken), name)
	}
	s.Equal(constants.TaskStatusActive, s.taskStatus(event.Payload.IdTask))
	s.Len(s.messages(conv), 1)

	s.complete(event.Payload.IdTask, reportDraftBody, event.Payload.RunToken)
	s.Equal(constants.ConversationMessageReportDraft, s.lastMessage(conv).Kind)

	chat := s.startTurn(s.create(ptr(s.P1)), "hello")
	s.Equal(http.StatusBadRequest, s.status("POST", fmt.Sprintf("/api/private/agent/task/%d/complete", chat.Payload.IdTask), reportDraftBody, chat.Payload.RunToken))
}

func (s *AgentConversationDispatchSuite) TestReportChat_RetryBringsTheNewEditorContent() {
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	event := s.startReportTurn(conv, "a report please")
	s.complete(event.Payload.IdTask, `{"outcome":"errored","errorReason":"stage_not_submitted"}`, s.AgentKey)
	s.Equal([]string{"user: In the editor"}, s.definitions(conv), "the content is not lost after an error")
	url := conversationPath(conv, "/retry")

	s.call(http.StatusBadRequest, s.OwnerToken, "POST", url, ``, nil)
	s.callCode(http.StatusBadRequest, "REPORT_DEFINITION_INVALID", s.OwnerToken, "POST", url, `{`+editorContent(`{"v":1}`)+`}`)
	s.call(http.StatusNoContent, s.OwnerToken, "POST", url, `{`+editorContent(strings.ReplaceAll(editorDefinition, "In the editor", "Changed by hand"))+`}`, nil)

	s.Equal([]string{"user: Changed by hand"}, s.definitions(conv))
	s.tick()
	s.Contains(string(s.nextReportEvent().report.Definition), "Changed by hand")
}

func (s *AgentConversationDispatchSuite) TestReportChat_StopAndRestart() {
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	event := s.startReportTurn(conv, "a report please")
	s.recovered()
	s.Equal(constants.PhaseQueued, s.chatRun(conv).Phase)
	s.tick()
	again := s.nextReportEvent()
	s.NotEqual(event.Payload.IdTask, again.Payload.IdTask)
	s.Equal(constants.StageReport, again.Payload.Stage)

	s.Equal(http.StatusNoContent, s.stop(conv, again.Payload.IdTask, s.OwnerToken))
	s.Equal([]int64{again.Payload.IdTask}, s.nextCancelled())
	s.Equal(constants.ConversationMessageCancelled, s.lastMessage(conv).Kind)
	s.Equal([]string{"user: In the editor"}, s.definitions(conv), "the content is not lost after Stop")

	s.postReport(conv, s.OwnerToken, "again", editorDefinition)
	s.Equal(http.StatusNoContent, s.stopQueued(conv, s.OwnerToken))
	s.requireStoppedInQueue(conv)
}

func (s *AgentConversationDispatchSuite) TestReportChat_LosesTheRightToEdit() {
	ctx := context.Background()
	report := s.newReport(s.OwnerToken, s.P3, "Theirs", false)
	conv := s.newReportChat(s.OwnerToken, report)
	event := s.startReportTurn(conv, "a report please")
	// The report now belongs to somebody else and the owner only sees it.
	_, err := s.App.Pool.Exec(ctx, `UPDATE issues.report SET is_shared = true, create_by = (SELECT id_user FROM users.user WHERE email = 'test@test.sk') WHERE id_report = $1`, report.IdReport)
	s.Require().NoError(err)

	s.Equal(http.StatusForbidden, s.status("GET", s.issuesURL(s.P3), "", event.Payload.RunToken), "the running turn reads nothing more")
	s.complete(event.Payload.IdTask, reportReplyBody, event.Payload.RunToken)
	s.call(http.StatusForbidden, s.OwnerToken, "POST", conversationPath(conv, "/message"), `{"message":"x",`+editorContent(editorDefinition)+`}`, nil)
	s.call(http.StatusForbidden, s.OwnerToken, "GET", reportConversationUrl(report), "", nil)
}

func (s *AgentConversationDispatchSuite) TestReportChat_RefusesWhatBelongsToAChat() {
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	event := s.startReportTurn(conv, "a report please")
	s.complete(event.Payload.IdTask, reportReplyBody, event.Payload.RunToken)

	s.call(http.StatusBadRequest, s.OwnerToken, "POST", conversationPath(conv, "/project"), fmt.Sprintf(`{"idProject":%d}`, s.P3), nil)
	s.call(http.StatusBadRequest, s.OwnerToken, "DELETE", conversationPath(conv, fmt.Sprintf("/project/%d", s.P1)), "", nil)
	s.call(http.StatusBadRequest, s.OwnerToken, "POST", conversationPath(conv, "/task-draft"), fmt.Sprintf(`{"idMessage":%d}`, s.lastMessage(conv).IdMessage), nil)
}

func (s *AgentConversationDispatchSuite) TestReportChat_StaysOutOfTheChats() {
	var before, after model.AgentConversationUnreadCountRes
	s.call(http.StatusOK, s.OwnerToken, "GET", conversationUrl+"/unread-count", "", &before)
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	event := s.startReportTurn(conv, "a report please")
	s.complete(event.Payload.IdTask, reportReplyBody, event.Payload.RunToken)

	s.call(http.StatusOK, s.OwnerToken, "GET", conversationUrl+"/unread-count", "", &after)
	s.Equal(before.Count, after.Count)
	var listed []*model.AgentConversationListItem
	s.call(http.StatusOK, s.OwnerToken, "GET", conversationUrl, "", &listed)
	for _, item := range listed {
		s.NotEqual(conv.IdConversation, item.IdConversation)
	}
}

func (s *AgentConversationDispatchSuite) TestReportChat_IsPrivate() {
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Secret report name", true))
	event := s.startReportTurn(conv, "secret request")
	run := s.chatRun(conv)

	for name, token := range map[string]string{"member": s.MemberToken, "administrator": s.Token} {
		for _, url := range []string{
			fmt.Sprintf("%s?limit=100&idProject=%d", runListURL, s.P1),
			"/api/private/agent/fleet",
			fmt.Sprintf("/api/private/agent/activity?idProject=%d", s.P1),
		} {
			res := Request(s.T(), s.App, "GET", url, "", token)
			body := readBody(s.T(), res)
			s.Equal(http.StatusOK, res.StatusCode, name+" "+url)
			s.NotContains(body, "Secret report name", name+" "+url)
			s.NotContains(body, "secret request", name+" "+url)
			s.NotContains(body, fmt.Sprintf(`"idRun":%d,`, run.IdRun), name+" "+url)
		}
		s.Nil(s.overviewOf(s.P1, token).Current, name)
		for _, path := range []string{"", "/message", fmt.Sprintf("/thinking?idTask=%d", event.Payload.IdTask)} {
			s.Equal(http.StatusNotFound, s.status("GET", conversationPath(conv, path), "", token), name+" "+path)
		}
		s.Equal(http.StatusNotFound, s.status("GET", fmt.Sprintf("/api/private/agent/run/%d", run.IdRun), "", token), name)
	}
	audience, err := injector.GetRunKinds().For(run).Audience(context.Background(), run)
	s.Require().NoError(err)
	s.Equal([]int64{s.Owner.IdUser}, audience)
	s.complete(event.Payload.IdTask, reportReplyBody, event.Payload.RunToken)
}

func (s *AgentConversationDispatchSuite) TestReportChat_GoesBeforeQueuedTasksAndSharesTheQueueWithChats() {
	idRunIssue := s.queuedIssueRun("waits for the report")
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	s.postReport(conv, s.OwnerToken, "first", editorDefinition)
	chat := s.create(ptr(s.P1))
	s.post(chat, "second")
	detail := &model.AgentConversationDetail{}
	s.call(http.StatusOK, s.OwnerToken, "GET", conversationPath(chat, ""), "", detail)
	s.Equal(2, *detail.AgentStatus.QueuePosition)

	s.tick()
	s.Equal(constants.StageReport, s.nextReportEvent().Payload.Stage)
	s.Empty(s.tasks(idRunIssue))
}

func (s *AgentConversationDispatchSuite) TestReportChat_SettledContent() {
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	settle := conversationPath(conv, "/draft/settle")
	event := s.startReportTurn(conv, "a report please")
	s.complete(event.Payload.IdTask, reportDraftBody, event.Payload.RunToken)
	s.False(s.load(conv).IsDraftSettled)

	s.call(http.StatusNotFound, s.MemberToken, "POST", settle, "", nil)
	s.call(http.StatusNoContent, s.OwnerToken, "POST", settle, "", nil)
	s.call(http.StatusNoContent, s.OwnerToken, "POST", settle, "", nil)
	s.True(s.load(conv).IsDraftSettled)

	s.postReport(conv, s.OwnerToken, "more", editorDefinition)
	s.False(s.load(conv).IsDraftSettled, "a new message brings new content")
	s.call(http.StatusNoContent, s.OwnerToken, "POST", settle, "", nil)
	s.tick()
	next := s.nextReportEvent()
	s.complete(next.Payload.IdTask, reportDraftBody, next.Payload.RunToken)
	s.False(s.load(conv).IsDraftSettled, "so does a draft")

	s.call(http.StatusBadRequest, s.OwnerToken, "POST", conversationPath(s.create(ptr(s.P1)), "/draft/settle"), "", nil)
}

func (s *AgentConversationDispatchSuite) serviceWith(recorder *notifytest.Recorder) *service.AgentConversationService {
	return service.NewAgentConversationService(s.App.Pool, injector.GetAgentConversationRepository(), injector.GetAgentRunRepository(),
		injector.GetAgentTaskRepository(), injector.GetUserRepository(), injector.GetAgentGatewayRepository(), injector.GetProjectRepository(),
		injector.GetAclService(), injector.GetAgentTaskConfigService(), injector.GetReportService(), recorder)
}

func (s *AgentConversationDispatchSuite) TestReportChat_OtherTabsHearWhatTheOwnerDid() {
	ctx := context.Background()
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	recorder := &notifytest.Recorder{}
	svc := s.serviceWith(recorder)
	reportUpdateAt := time.Now().UTC()
	content := &model.AgentConversationReportContent{Definition: json.RawMessage(editorDefinition), ReportUpdateAt: &reportUpdateAt}

	message, err := svc.CreateReportMessage(ctx, s.Owner, conv.IdConversation, "a report please", content)
	s.Require().NoError(err)
	notice := s.onlyNotice(recorder, notify.SubjectAgentConversation)
	s.Equal(notify.ActionCreate, notice.Action)
	s.requireNoticeMatchesDetail(conv, notice)
	s.Equal(message, notice.Payload.(*model.AgentConversationMessageNotice).AgentConversationMessage)
	s.JSONEq(editorDefinition, string(message.Definition))

	s.tick()
	event := s.nextReportEvent()
	s.complete(event.Payload.IdTask, `{"outcome":"errored"}`, s.AgentKey)
	recorder.Drain()
	s.Require().NoError(svc.RetryReport(ctx, s.Owner, conv.IdConversation, content))
	notice = s.onlyNotice(recorder, notify.SubjectAgentConversation)
	s.Equal(notify.ActionUpdate, notice.Action)
	s.requireNoticeMatchesDetail(conv, notice)
	s.Equal(message.IdMessage, notice.Payload.(*model.AgentConversationMessageNotice).IdMessage)

	recorder.Drain()
	for range 2 {
		s.Require().NoError(svc.SettleDraft(ctx, s.Owner, conv.IdConversation))
	}
	notice = s.onlyNotice(recorder, notify.SubjectAgentConversationState)
	s.Equal(notify.ActionUpdate, notice.Action)
	s.requireNoticeMatchesDetail(conv, notice)
	s.True(notice.Payload.(*model.AgentConversationStateNotice).IsDraftSettled)

	recorder.Drain()
	_, err = svc.DeleteConversation(ctx, s.Owner, conv.IdConversation)
	s.Require().NoError(err)
	notice = s.onlyNotice(recorder, notify.SubjectAgentConversationState)
	s.Equal(notify.ActionDelete, notice.Action)
	s.Equal([]int64{s.Owner.IdUser}, notice.IdsUser)
	s.Equal(&model.AgentConversationDeletedNotice{IdConversation: conv.IdConversation}, notice.Payload)
}

func (s *AgentConversationDispatchSuite) conversationExists(conv *model.AgentConversation) bool {
	s.T().Helper()
	var exists bool
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(),
		`SELECT EXISTS (SELECT 1 FROM agent.conversation WHERE id_conversation = $1)`, conv.IdConversation).Scan(&exists))
	return exists
}

func (s *AgentConversationDispatchSuite) TestReportDeleted_ConversationsOfEverybodyGo() {
	report := s.newReport(s.OwnerToken, s.P1, "Weekly", true)
	mine, theirs := s.newReportChat(s.OwnerToken, report), s.newReportChat(s.Token, report)
	event := s.startReportTurn(mine, "a report please")
	s.postReport(theirs, s.Token, "me too", editorDefinition)

	s.call(http.StatusNoContent, s.OwnerToken, "DELETE", fmt.Sprintf("%s/%d", reportUrl, report.IdReport), "", nil)

	s.False(s.conversationExists(mine))
	s.False(s.conversationExists(theirs))
	s.False(s.runExists(event.IdRun))
	s.awaitEvents(map[string]int64{"run_discarded": event.IdRun})
	s.Equal(http.StatusUnauthorized, s.status("GET", s.issuesURL(s.P1), "", event.Payload.RunToken))
}

func (s *AgentConversationDispatchSuite) TestReportAuthorDeleted_ConversationsOfOthersGo() {
	ctx := context.Background()
	authorToken := createUserAsAdmin(s.T(), s.App, s.Token, `{"name":"report author","email":"report-author@test.sk","password":"kreslo"}`)
	author, err := injector.GetUserRepository().LoadUserByEmail(ctx, "report-author@test.sk")
	s.Require().NoError(err)
	s.addMember(s.P1, author.IdUser)
	report := s.newReport(authorToken, s.P1, "Weekly", true)
	conv := s.newReportChat(s.Token, report)
	s.postReport(conv, s.Token, "a report please", editorDefinition)
	s.tick()
	event := s.nextReportEvent()

	s.call(http.StatusOK, s.Token, "DELETE", fmt.Sprintf("/api/private/admin/user/%d", author.IdUser), "", nil)

	s.False(s.conversationExists(conv))
	s.False(s.runExists(event.IdRun))
	s.awaitEvents(map[string]int64{"run_discarded": event.IdRun})
}

func (s *AgentConversationDispatchSuite) TestProjectDeleted_AgentWorkOfEveryKindGoes() {
	ctx := context.Background()
	idProject := createProject(s.T(), s.App, s.Token, "project with agent work")
	s.addMember(idProject, s.Agent)
	conv := s.newReportChat(s.Token, s.newReport(s.Token, idProject, "Weekly", false))
	s.postReport(conv, s.Token, "a report please", editorDefinition)
	s.tick()
	reportRun := s.nextReportEvent().IdRun

	created := createIssue(s.T(), s.App, s.Token, idProject, "worked on by an agent")
	var issueRun int64
	s.Require().NoError(s.App.Pool.QueryRow(ctx, `
		INSERT INTO agent.run (id_issue, id_user_agent, id_project, phase, stage_plan)
		VALUES ($1, $2, $3, 'closed', '{"stages":[]}') RETURNING id_run`,
		created.IdIssue, s.Agent, idProject).Scan(&issueRun))
	_, err := s.App.Pool.Exec(ctx, `
		WITH result AS (
			INSERT INTO messages.message (message, id_user_from) VALUES ('the design', $2) RETURNING id_message
		), linked AS (
			INSERT INTO messages.issue_message (id_issue_to, id_message) SELECT $3, id_message FROM result
		)
		INSERT INTO agent.task (id_run, id_user_agent, stage, attempt_no, status, id_result_message)
		SELECT $1, $2, 'design', 1, 'completed', id_message FROM result`, issueRun, s.Agent, created.IdIssue)
	s.Require().NoError(err)

	s.call(http.StatusOK, s.Token, "DELETE", fmt.Sprintf("/api/private/project/%d", idProject), "", nil)

	s.False(s.conversationExists(conv))
	s.False(s.runExists(reportRun))
	s.False(s.runExists(issueRun))
}

func (s *AgentConversationDispatchSuite) TestReportChat_MigrationDownRemovesOnlyReportConversations() {
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	event := s.startReportTurn(conv, "a report please")
	s.complete(event.Payload.IdTask, reportDraftBody, event.Payload.RunToken)
	chat := s.create(ptr(s.P1))
	s.post(chat, "stays")

	db := openGooseDB(s.T())
	defer func() { s.Require().NoError(goose.Up(db, ".")) }()
	s.Require().NoError(goose.DownTo(db, ".", migrationBeforeReportChat))

	s.False(s.conversationExists(conv))
	s.False(s.runExists(event.IdRun))
	s.True(s.conversationExists(chat))
}

// callTool calls an MCP tool of the report stage and returns the raw answer.
func (s *AgentConversationDispatchSuite) callTool(token, name, arguments string) string {
	s.T().Helper()
	session := ""
	call := func(body string) *http.Response {
		res := RequestWithHeaders(s.T(), s.App, "POST", "/mcp/report/http", body, map[string]string{
			"Content-Type": "application/json", "Accept": "application/json, text/event-stream",
			"Authorization": "Bearer " + token, "Mcp-Session-Id": session,
		})
		s.requireOk(res)
		return res
	}
	session = call(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}`).Header.Get("Mcp-Session-Id")
	return readBody(s.T(), call(fmt.Sprintf(`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":%q,"arguments":%s}}`, name, arguments)))
}

func (s *AgentConversationDispatchSuite) TestReportChat_AgentWorksThroughMcp() {
	conv := s.newReportChat(s.OwnerToken, s.newReport(s.OwnerToken, s.P1, "Weekly", false))
	event := s.startReportTurn(conv, "a report please")
	token := event.Payload.RunToken

	guide := s.callTool(token, "get_report_guide", `{}`)
	s.Contains(guide, "# Report definition")
	s.Contains(guide, `\"definitionBytes\":32768`)
	s.NotContains(guide, `"isError":true`)

	handIn := func(definition string) string {
		return s.callTool(token, "complete_stage", fmt.Sprintf(
			`{"id_task":%d,"outcome":"output_submitted","message_kind":"report_draft","message":"Here it is.","definition":%s}`, event.Payload.IdTask, definition))
	}
	refused := handIn(`{"v":1,"filters":[],"blocks":[{"id":"n","type":"nope"}]}`)
	s.Contains(refused, `"isError":true`)
	s.Contains(refused, "blocks[0].type")

	s.NotContains(handIn(strconv.Quote(draftedDefinition)), `"isError":true`, "an object sent as a text")
	s.JSONEq(draftedDefinition, string(s.lastMessage(conv).Definition))
}
