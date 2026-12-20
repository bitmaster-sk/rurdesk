package test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/stretchr/testify/suite"
)

// AttachmentTempLinkApiSuite pins the HTTP side of one-time links: issued with a bearer, redeemed
// without one, refused with 404 once spent.
type AttachmentTempLinkApiSuite struct {
	suite.Suite
	App           *issue.Application
	Token         string
	MemberToken   string
	OutsiderToken string
	Member        *model.User
	IdProject     int64
	Issue         model.Issue
}

func TestAttachmentTempLinkApiSuite(t *testing.T) {
	suite.Run(t, new(AttachmentTempLinkApiSuite))
}

func (s *AttachmentTempLinkApiSuite) SetupSuite() {
	s.App = Setup(s.T())
	s.Token = Token(s.T(), s.App)
	s.MemberToken = createUserAsAdmin(s.T(), s.App, s.Token,
		`{"name":"temp link api member","email":"temp-link-api-member@test.sk","password":"kreslo"}`)
	s.OutsiderToken = createUserAsAdmin(s.T(), s.App, s.Token,
		`{"name":"temp link api outsider","email":"temp-link-api-outsider@test.sk","password":"kreslo"}`)
	member, err := injector.GetUserRepository().LoadUserByEmail(context.Background(), "temp-link-api-member@test.sk")
	s.Require().NoError(err)
	s.Member = member

	s.IdProject = createProject(s.T(), s.App, s.Token, "attachment-temp-link-api")
	addMember(s.T(), s.App, s.Token, s.IdProject, s.Member.IdUser)
	s.Issue = createIssue(s.T(), s.App, s.Token, s.IdProject, "temp link api issue")
}

func (s *AttachmentTempLinkApiSuite) decodeTempLink(res *http.Response) model.AttachmentTempLinkRes {
	body := readBody(s.T(), res)
	s.Require().Equal(http.StatusOK, res.StatusCode, body)
	var tempLink model.AttachmentTempLinkRes
	s.Require().NoError(json.Unmarshal([]byte(body), &tempLink))
	return tempLink
}

func (s *AttachmentTempLinkApiSuite) uploadTempLink(token string, idIssue int64, fileName string) *http.Response {
	return Request(s.T(), s.App, http.MethodPost, fmt.Sprintf("/api/private/issue/%d/attachment/upload-temp-link", idIssue),
		fmt.Sprintf(`{"fileName":%q}`, fileName), token)
}

func (s *AttachmentTempLinkApiSuite) uploadTempLinkOk(fileName string) model.AttachmentTempLinkRes {
	return s.decodeTempLink(s.uploadTempLink(s.MemberToken, s.Issue.IdIssue, fileName))
}

func (s *AttachmentTempLinkApiSuite) redeemUpload(path string, content []byte) *http.Response {
	return Request(s.T(), s.App, http.MethodPut, path, string(content), "")
}

func (s *AttachmentTempLinkApiSuite) redeemUploadOk(path string, content []byte) model.AttachmentUploadedRes {
	res := s.redeemUpload(path, content)
	body := readBody(s.T(), res)
	s.Require().Equal(http.StatusOK, res.StatusCode, body)
	var uploaded model.AttachmentUploadedRes
	s.Require().NoError(json.Unmarshal([]byte(body), &uploaded))
	return uploaded
}

func (s *AttachmentTempLinkApiSuite) issueAttachmentCount() int {
	var count int
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(),
		"SELECT count(*) FROM files.attachment WHERE id_issue = $1", s.Issue.IdIssue).Scan(&count))
	return count
}

func (s *AttachmentTempLinkApiSuite) requireErrorCode(res *http.Response, status int, code string) {
	body := readBody(s.T(), res)
	s.Require().Equal(status, res.StatusCode, body)
	s.Require().Contains(body, `"code":"`+code+`"`)
}

func (s *AttachmentTempLinkApiSuite) TestDownloadTempLink_RoundTrip() {
	uploaded := uploadAttachmentOk(s.T(), s.App, s.MemberToken, model.IssueRecipientType, s.Issue.IdIssue, "shot.png", pngContent)

	tempLink := s.decodeTempLink(Request(s.T(), s.App, http.MethodGet,
		"/api/private/attachment/"+uploaded.IdAttachment.String()+"/download-temp-link", "", s.MemberToken))
	s.NotEmpty(tempLink.Path)
	s.Equal(300, tempLink.ExpiresInSeconds)
	s.Require().NotNil(tempLink.Attachment)
	s.Equal("shot.png", tempLink.Attachment.FileName)
	s.Equal("shot.png", tempLink.LocalName)

	res := Request(s.T(), s.App, http.MethodGet, tempLink.Path, "", "")
	s.Require().Equal(http.StatusOK, res.StatusCode)
	body, err := io.ReadAll(res.Body)
	s.Require().NoError(err)
	s.Equal(pngContent, body)
	s.True(strings.HasPrefix(res.Header.Get("Content-Disposition"), "attachment"), res.Header.Get("Content-Disposition"))
	s.Equal("no-store", res.Header.Get("Cache-Control"))
	s.Equal("nosniff", res.Header.Get("X-Content-Type-Options"))

	again := Request(s.T(), s.App, http.MethodGet, tempLink.Path, "", "")
	s.requireErrorCode(again, http.StatusNotFound, "NOT_FOUND")
}

func (s *AttachmentTempLinkApiSuite) TestDownloadTempLink_Outsider() {
	uploaded := uploadAttachmentOk(s.T(), s.App, s.MemberToken, model.IssueRecipientType, s.Issue.IdIssue, "secret-name.png", pngContent)

	res := Request(s.T(), s.App, http.MethodGet,
		"/api/private/attachment/"+uploaded.IdAttachment.String()+"/download-temp-link", "", s.OutsiderToken)
	body := readBody(s.T(), res)
	s.Equal(http.StatusForbidden, res.StatusCode, body)
	s.NotContains(body, "secret-name")
	s.NotContains(body, "image/png")
}

func (s *AttachmentTempLinkApiSuite) TestUploadTempLink_RoundTrip() {
	tempLink := s.uploadTempLinkOk("notes.txt")
	s.Equal(300, tempLink.ExpiresInSeconds)
	uploaded := s.redeemUploadOk(tempLink.Path, []byte("hello notes"))
	s.Equal("[notes.txt](attachment:"+uploaded.IdAttachment.String()+")", uploaded.Markdown)

	imageTempLink := s.uploadTempLinkOk("shot.png")
	image := s.redeemUploadOk(imageTempLink.Path, pngContent)
	s.True(strings.HasPrefix(image.Markdown, "![shot.png](attachment:"), image.Markdown)

	before := s.issueAttachmentCount()
	s.requireErrorCode(s.redeemUpload(tempLink.Path, []byte("again")), http.StatusNotFound, "NOT_FOUND")
	s.Equal(before, s.issueAttachmentCount())
}

func (s *AttachmentTempLinkApiSuite) TestUploadTempLink_Refusals() {
	s.requireErrorCode(s.uploadTempLink(s.OutsiderToken, s.Issue.IdIssue, "notes.txt"), http.StatusForbidden, "FORBIDDEN")
	s.requireErrorCode(s.uploadTempLink(s.MemberToken, 999999999, "notes.txt"), http.StatusNotFound, "NOT_FOUND")

	res := Request(s.T(), s.App, http.MethodPost, fmt.Sprintf("/api/private/issue/%d/attachment/upload-temp-link", s.Issue.IdIssue), `{}`, s.MemberToken)
	s.requireErrorCode(res, http.StatusBadRequest, "BAD_REQUEST")
}

func (s *AttachmentTempLinkApiSuite) TestRedeemUpload_Errors() {
	s.T().Cleanup(func() { setAttachmentMaxSizeMb(s.T(), s.App, s.Token, 25) })
	setAttachmentMaxSizeMb(s.T(), s.App, s.Token, 1)

	tempLink := s.uploadTempLinkOk("big.txt")
	s.requireErrorCode(s.redeemUpload(tempLink.Path, bytes.Repeat([]byte("a"), 2<<20)), http.StatusRequestEntityTooLarge, "ATTACHMENT_TOO_LARGE")
	s.redeemUploadOk(tempLink.Path, []byte("small enough"))

	svgTempLink := s.uploadTempLinkOk("picture.svg")
	s.requireErrorCode(s.redeemUpload(svgTempLink.Path, []byte(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`)),
		http.StatusUnsupportedMediaType, "ATTACHMENT_TYPE_NOT_ALLOWED")

	emptyTempLink := s.uploadTempLinkOk("empty.txt")
	s.requireErrorCode(s.redeemUpload(emptyTempLink.Path, nil), http.StatusBadRequest, "BAD_REQUEST")

	s.requireErrorCode(s.redeemUpload("/api/public/attachment-temp-link/made-up", []byte("hello")), http.StatusNotFound, "NOT_FOUND")
}

func (s *AttachmentTempLinkApiSuite) listAttachments(token string, idIssue int64) *http.Response {
	return Request(s.T(), s.App, http.MethodGet, fmt.Sprintf("/api/private/issue/%d/attachment", idIssue), "", token)
}

func (s *AttachmentTempLinkApiSuite) TestListIssueAttachments_DescriptionAndMessages() {
	listed := createIssue(s.T(), s.App, s.Token, s.IdProject, "temp link api listed issue")
	uploadTo := func(fileName string) model.AttachmentUploadedRes {
		tempLink := s.decodeTempLink(s.uploadTempLink(s.MemberToken, listed.IdIssue, fileName))
		return s.redeemUploadOk(tempLink.Path, []byte("content of "+fileName))
	}
	inDescription := uploadTo("described.txt")
	inComment := uploadTo("commented.txt")
	uploadTo("unlinked.txt")

	res := editIssueDescription(s.T(), s.App, s.MemberToken, listed, "see "+inDescription.Markdown)
	s.Require().Equal(http.StatusOK, res.StatusCode, readBody(s.T(), res))
	comment := postMessageWithTextOk(s.T(), s.App, s.MemberToken, model.IssueRecipientType, listed.IdIssue, "see "+inComment.Markdown)

	res = s.listAttachments(s.MemberToken, listed.IdIssue)
	body := readBody(s.T(), res)
	s.Require().Equal(http.StatusOK, res.StatusCode, body)
	var attachments []model.IssueAttachment
	s.Require().NoError(json.Unmarshal([]byte(body), &attachments))
	s.Require().Len(attachments, 2, body)
	byId := map[string]model.IssueAttachment{}
	for _, attachment := range attachments {
		byId[attachment.IdAttachment.String()] = attachment
	}
	described, ok := byId[inDescription.IdAttachment.String()]
	s.Require().True(ok, body)
	s.Nil(described.IdMessage)
	s.Equal("described.txt", described.FileName)
	commented, ok := byId[inComment.IdAttachment.String()]
	s.Require().True(ok, body)
	s.Require().NotNil(commented.IdMessage)
	s.Equal(comment.IdMessage, *commented.IdMessage)
}

func (s *AttachmentTempLinkApiSuite) TestListIssueAttachments_Outsider() {
	s.requireErrorCode(s.listAttachments(s.OutsiderToken, s.Issue.IdIssue), http.StatusForbidden, "FORBIDDEN")
}

func (s *AttachmentTempLinkApiSuite) TestListIssueAttachments_Empty() {
	empty := createIssue(s.T(), s.App, s.Token, s.IdProject, "temp link api empty issue")
	res := s.listAttachments(s.MemberToken, empty.IdIssue)
	body := readBody(s.T(), res)
	s.Require().Equal(http.StatusOK, res.StatusCode, body)
	s.JSONEq(`[]`, body)
}

func (s *AttachmentTempLinkApiSuite) TestListIssueAttachments_UnknownIssue() {
	s.requireErrorCode(s.listAttachments(s.MemberToken, 999999999), http.StatusNotFound, "NOT_FOUND")
}

// The Redis key of a temp link is computable by anyone who holds the temp link; it must never work as a
// session bearer.
func (s *AttachmentTempLinkApiSuite) TestTempLinkKey_IsNoSession() {
	uploaded := uploadAttachmentOk(s.T(), s.App, s.MemberToken, model.IssueRecipientType, s.Issue.IdIssue, "shot.png", pngContent)
	tempLink := s.decodeTempLink(Request(s.T(), s.App, http.MethodGet,
		"/api/private/attachment/"+uploaded.IdAttachment.String()+"/download-temp-link", "", s.MemberToken))
	key := service.AttachmentTempLinkKey(strings.TrimPrefix(tempLink.Path, constants.AttachmentTempLinkPathPrefix))

	res := Request(s.T(), s.App, http.MethodGet, "/api/private/user", "", key)
	readBody(s.T(), res)
	s.Contains([]int{http.StatusUnauthorized, http.StatusServiceUnavailable}, res.StatusCode)
}

// A file name is stored with the temp link; an oversize request is refused and a long name is cut
// before it reaches Redis.
func (s *AttachmentTempLinkApiSuite) TestUploadTempLink_LongFileName() {
	huge := strings.Repeat("a", 100<<10)
	s.requireErrorCode(s.uploadTempLink(s.MemberToken, s.Issue.IdIssue, huge), http.StatusBadRequest, "BAD_REQUEST")

	tempLink := s.uploadTempLinkOk(strings.Repeat("b", 1000) + ".txt")
	cache, err := injector.GetCache()
	s.Require().NoError(err)
	stored, err := cache.Get(context.Background(),
		service.AttachmentTempLinkKey(strings.TrimPrefix(tempLink.Path, constants.AttachmentTempLinkPathPrefix))).Result()
	s.Require().NoError(err)
	s.Less(len(stored), 600)
}

// Without Content-Length the size is known only while reading, after the temp link is spent; such an
// upload is refused up front and the temp link stays usable.
func (s *AttachmentTempLinkApiSuite) TestRedeemUpload_RequiresContentLength() {
	tempLink := s.uploadTempLinkOk("chunked.txt")

	req := httptest.NewRequest(http.MethodPut, tempLink.Path, strings.NewReader("hello chunked"))
	req.ContentLength = -1
	recorder := httptest.NewRecorder()
	s.App.ServeHTTP(recorder, req)
	s.requireErrorCode(recorder.Result(), http.StatusLengthRequired, "CONTENT_LENGTH_REQUIRED")

	s.redeemUploadOk(tempLink.Path, []byte("hello with length"))
}
