package test

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/iotest"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/go-redis/redis/v8"
	"github.com/google/uuid"
	"github.com/stretchr/testify/suite"
)

// AttachmentTempLinkServiceSuite pins the one-time links: a temp link is issued only to a user who may
// read the attachment or write to the task, it is spent by any redeem attempt, and the raw token
// never becomes a Redis key.
type AttachmentTempLinkServiceSuite struct {
	suite.Suite
	App         *issue.Application
	Token       string
	MemberToken string
	Member      *model.User
	Outsider    *model.User
	IdProject   int64
	Issue       model.Issue
	TempLinks   *service.AttachmentTempLinkService
	Cache       *redis.Client
}

func TestAttachmentTempLinkServiceSuite(t *testing.T) {
	suite.Run(t, new(AttachmentTempLinkServiceSuite))
}

func (s *AttachmentTempLinkServiceSuite) SetupSuite() {
	s.App = Setup(s.T())
	s.Token = Token(s.T(), s.App)
	ctx := context.Background()

	s.MemberToken = createUserAsAdmin(s.T(), s.App, s.Token,
		`{"name":"temp link member","email":"temp-link-member@test.sk","password":"kreslo"}`)
	createUserAsAdmin(s.T(), s.App, s.Token,
		`{"name":"temp link outsider","email":"temp-link-outsider@test.sk","password":"kreslo"}`)
	member, err := injector.GetUserRepository().LoadUserByEmail(ctx, "temp-link-member@test.sk")
	s.Require().NoError(err)
	s.Member = member
	outsider, err := injector.GetUserRepository().LoadUserByEmail(ctx, "temp-link-outsider@test.sk")
	s.Require().NoError(err)
	s.Outsider = outsider

	s.IdProject = createProject(s.T(), s.App, s.Token, "attachment-temp-link-service")
	addMember(s.T(), s.App, s.Token, s.IdProject, s.Member.IdUser)
	s.Issue = createIssue(s.T(), s.App, s.Token, s.IdProject, "temp link service issue")

	s.TempLinks, err = injector.GetAttachmentTempLinkService()
	s.Require().NoError(err)
	s.Cache, err = injector.GetCache()
	s.Require().NoError(err)
}

func (s *AttachmentTempLinkServiceSuite) uploadPng() model.AttachmentRes {
	return uploadAttachmentOk(s.T(), s.App, s.MemberToken, model.IssueRecipientType, s.Issue.IdIssue, "shot.png", pngContent)
}

func (s *AttachmentTempLinkServiceSuite) tokenOf(tempLink *model.AttachmentTempLinkRes) string {
	s.Require().True(strings.HasPrefix(tempLink.Path, constants.AttachmentTempLinkPathPrefix), tempLink.Path)
	return strings.TrimPrefix(tempLink.Path, constants.AttachmentTempLinkPathPrefix)
}

func (s *AttachmentTempLinkServiceSuite) requireCode(err error, code string) {
	s.Require().Error(err)
	var appErr *errs.Error
	s.Require().True(errs.As(err, &appErr), "not an app error: %v", err)
	s.Require().Equal(code, appErr.Code)
}

func (s *AttachmentTempLinkServiceSuite) issueAttachmentCount() int {
	var count int
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(),
		"SELECT count(*) FROM files.attachment WHERE id_issue = $1", s.Issue.IdIssue).Scan(&count))
	return count
}

func (s *AttachmentTempLinkServiceSuite) TestIssueDownload_RedeemReturnsContentOnce() {
	ctx := context.Background()
	uploaded := s.uploadPng()

	tempLink, err := s.TempLinks.IssueDownload(ctx, *s.Member, uploaded.IdAttachment)
	s.Require().NoError(err)
	token := s.tokenOf(tempLink)
	s.Len(token, 43)
	s.Equal(300, tempLink.ExpiresInSeconds)
	s.Require().NotNil(tempLink.Attachment)
	s.Equal("shot.png", tempLink.Attachment.FileName)
	s.Equal("shot.png", tempLink.LocalName)

	ttl, err := s.Cache.TTL(ctx, service.AttachmentTempLinkKey(token)).Result()
	s.Require().NoError(err)
	s.Greater(ttl, time.Duration(0))
	s.LessOrEqual(ttl, 5*time.Minute)

	other, err := s.TempLinks.IssueDownload(ctx, *s.Member, uploaded.IdAttachment)
	s.Require().NoError(err)
	s.NotEqual(tempLink.Path, other.Path)

	attachment, content, err := s.TempLinks.RedeemDownload(ctx, token)
	s.Require().NoError(err)
	body, err := io.ReadAll(content)
	s.Require().NoError(err)
	s.Require().NoError(content.Close())
	s.Equal(pngContent, body)
	s.Equal(uploaded.IdAttachment, attachment.IdAttachment)

	_, _, err = s.TempLinks.RedeemDownload(ctx, token)
	s.requireCode(err, "NOT_FOUND")
}

func (s *AttachmentTempLinkServiceSuite) TestIssueDownload_Outsider() {
	uploaded := s.uploadPng()
	_, err := s.TempLinks.IssueDownload(context.Background(), *s.Outsider, uploaded.IdAttachment)
	s.requireCode(err, "FORBIDDEN")
}

func (s *AttachmentTempLinkServiceSuite) TestIssueDownload_Unknown() {
	_, err := s.TempLinks.IssueDownload(context.Background(), *s.Member, uuid.New())
	s.requireCode(err, "NOT_FOUND")
}

func (s *AttachmentTempLinkServiceSuite) TestIssueUpload_RedeemStoresForIssuer() {
	ctx := context.Background()
	tempLink, err := s.TempLinks.IssueUpload(ctx, *s.Member, s.Issue.IdIssue, "notes.txt")
	s.Require().NoError(err)
	s.Equal(300, tempLink.ExpiresInSeconds)

	attachment, err := s.TempLinks.RedeemUpload(ctx, s.tokenOf(tempLink), strings.NewReader("hello"))
	s.Require().NoError(err)
	s.Require().NotNil(attachment.CreateBy)
	s.Equal(s.Member.IdUser, *attachment.CreateBy)
	s.Require().NotNil(attachment.IdIssue)
	s.Equal(s.Issue.IdIssue, *attachment.IdIssue)
	s.Equal("notes.txt", attachment.FileName)
	s.Equal(int64(5), attachment.Size)
}

func (s *AttachmentTempLinkServiceSuite) TestIssueUpload_ZipIsStoredUntouched() {
	ctx := context.Background()
	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	entry, err := writer.Create("inner.txt")
	s.Require().NoError(err)
	_, err = entry.Write([]byte("inside"))
	s.Require().NoError(err)
	s.Require().NoError(writer.Close())
	sent := archive.Bytes()

	tempLink, err := s.TempLinks.IssueUpload(ctx, *s.Member, s.Issue.IdIssue, "bundle.zip")
	s.Require().NoError(err)
	attachment, err := s.TempLinks.RedeemUpload(ctx, s.tokenOf(tempLink), bytes.NewReader(sent))
	s.Require().NoError(err)
	s.Equal("application/zip", attachment.MimeType)

	attachmentSvc, err := injector.GetAttachmentService()
	s.Require().NoError(err)
	_, content, err := attachmentSvc.Open(ctx, *s.Member, attachment.IdAttachment)
	s.Require().NoError(err)
	stored, err := io.ReadAll(content)
	s.Require().NoError(err)
	s.Require().NoError(content.Close())
	s.Equal(sent, stored)
}

func (s *AttachmentTempLinkServiceSuite) TestIssueUpload_Outsider() {
	_, err := s.TempLinks.IssueUpload(context.Background(), *s.Outsider, s.Issue.IdIssue, "notes.txt")
	s.requireCode(err, "FORBIDDEN")
}

func (s *AttachmentTempLinkServiceSuite) TestIssueUpload_EmptyName() {
	_, err := s.TempLinks.IssueUpload(context.Background(), *s.Member, s.Issue.IdIssue, "")
	s.requireCode(err, "BAD_REQUEST")
}

func (s *AttachmentTempLinkServiceSuite) TestIssueUpload_BoundedRunScope() {
	ctx := extctx.WithRunScope(context.Background(), extctx.RunScope{HasAgentAccess: false})
	_, err := s.TempLinks.IssueUpload(ctx, *s.Member, s.Issue.IdIssue, "notes.txt")
	s.requireCode(err, "FORBIDDEN")
}

func (s *AttachmentTempLinkServiceSuite) TestTempLinkKey_IsHashed() {
	ctx := context.Background()
	uploaded := s.uploadPng()
	tempLink, err := s.TempLinks.IssueDownload(ctx, *s.Member, uploaded.IdAttachment)
	s.Require().NoError(err)
	token := s.tokenOf(tempLink)

	raw, err := s.Cache.Exists(ctx, "attachment_temp_link:"+token).Result()
	s.Require().NoError(err)
	s.Equal(int64(0), raw)
	hashed, err := s.Cache.Exists(ctx, service.AttachmentTempLinkKey(token)).Result()
	s.Require().NoError(err)
	s.Equal(int64(1), hashed)
}

func (s *AttachmentTempLinkServiceSuite) TestRedeem_WrongKind() {
	ctx := context.Background()
	uploaded := s.uploadPng()
	tempLink, err := s.TempLinks.IssueDownload(ctx, *s.Member, uploaded.IdAttachment)
	s.Require().NoError(err)
	token := s.tokenOf(tempLink)

	_, err = s.TempLinks.RedeemUpload(ctx, token, strings.NewReader("hello"))
	s.requireCode(err, "NOT_FOUND")
	_, _, err = s.TempLinks.RedeemDownload(ctx, token)
	s.requireCode(err, "NOT_FOUND")
}

func (s *AttachmentTempLinkServiceSuite) TestRedeem_Expired() {
	ctx := context.Background()
	uploaded := s.uploadPng()
	tempLink, err := s.TempLinks.IssueDownload(ctx, *s.Member, uploaded.IdAttachment)
	s.Require().NoError(err)
	token := s.tokenOf(tempLink)

	s.Require().NoError(s.Cache.PExpire(ctx, service.AttachmentTempLinkKey(token), time.Millisecond).Err())
	time.Sleep(20 * time.Millisecond)
	_, _, err = s.TempLinks.RedeemDownload(ctx, token)
	s.requireCode(err, "NOT_FOUND")
}

func (s *AttachmentTempLinkServiceSuite) TestRedeemUpload_AbortedBodyIsBadRequest() {
	ctx := context.Background()
	before := s.issueAttachmentCount()
	tempLink, err := s.TempLinks.IssueUpload(ctx, *s.Member, s.Issue.IdIssue, "aborted.txt")
	s.Require().NoError(err)

	_, err = s.TempLinks.RedeemUpload(ctx, s.tokenOf(tempLink), iotest.ErrReader(io.ErrUnexpectedEOF))
	s.requireCode(err, "BAD_REQUEST")
	s.Equal(before, s.issueAttachmentCount())
}

func (s *AttachmentTempLinkServiceSuite) TestRedeemUpload_Refusals() {
	ctx := context.Background()
	refusals := []struct {
		name string
		body io.Reader
		code string
	}{
		{"empty", strings.NewReader(""), "BAD_REQUEST"},
		{"svg", strings.NewReader(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`), "ATTACHMENT_TYPE_NOT_ALLOWED"},
		{"html", strings.NewReader("<!DOCTYPE html><html></html>"), "ATTACHMENT_TYPE_NOT_ALLOWED"},
		{"too large", http.MaxBytesReader(nil, io.NopCloser(bytes.NewReader(make([]byte, 2<<20))), 1<<20), "ATTACHMENT_TOO_LARGE"},
	}
	for _, refusal := range refusals {
		s.Run(refusal.name, func() {
			before := s.issueAttachmentCount()
			tempLink, err := s.TempLinks.IssueUpload(ctx, *s.Member, s.Issue.IdIssue, "refused.bin")
			s.Require().NoError(err)
			token := s.tokenOf(tempLink)

			_, err = s.TempLinks.RedeemUpload(ctx, token, refusal.body)
			s.requireCode(err, refusal.code)
			_, err = s.TempLinks.RedeemUpload(ctx, token, strings.NewReader("hello"))
			s.requireCode(err, "NOT_FOUND")
			s.Equal(before, s.issueAttachmentCount())
		})
	}
}

// A temp link is redeemed through the regular checked Open and Upload, so access lost between issuing
// and redeeming refuses it.
func (s *AttachmentTempLinkServiceSuite) TestRedeem_AccessRevokedAfterIssue() {
	ctx := context.Background()
	createUserAsAdmin(s.T(), s.App, s.Token,
		`{"name":"temp link leaver","email":"temp-link-leaver@test.sk","password":"kreslo"}`)
	leaver, err := injector.GetUserRepository().LoadUserByEmail(ctx, "temp-link-leaver@test.sk")
	s.Require().NoError(err)
	addMember(s.T(), s.App, s.Token, s.IdProject, leaver.IdUser)
	uploaded := uploadAttachmentOk(s.T(), s.App, s.Token, model.IssueRecipientType, s.Issue.IdIssue, "shot.png", pngContent)

	download, err := s.TempLinks.IssueDownload(ctx, *leaver, uploaded.IdAttachment)
	s.Require().NoError(err)
	upload, err := s.TempLinks.IssueUpload(ctx, *leaver, s.Issue.IdIssue, "notes.txt")
	s.Require().NoError(err)

	res := Request(s.T(), s.App, "DELETE", fmt.Sprintf("/api/private/project/%d/member/user/%d", s.IdProject, leaver.IdUser), "", s.Token)
	requireStatus(s.T(), res, http.StatusOK)

	_, _, err = s.TempLinks.RedeemDownload(ctx, s.tokenOf(download))
	s.requireCode(err, "FORBIDDEN")
	before := s.issueAttachmentCount()
	_, err = s.TempLinks.RedeemUpload(ctx, s.tokenOf(upload), strings.NewReader("notes"))
	s.requireCode(err, "FORBIDDEN")
	s.Equal(before, s.issueAttachmentCount())
}
