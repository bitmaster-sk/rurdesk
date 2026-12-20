package service

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/go-redis/redis/v8"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	attachmentTempLinkKeyPrefix  = "attachment_temp_link:"
	attachmentTempLinkTokenBytes = 32
	attachmentTempLinkKindDown   = "download"
	attachmentTempLinkKindUp     = "upload"
	attachmentLocalNameMaxRunes  = 100
	// attachmentTempLinkValuePrefix keeps a temp link value from decoding as JSON: the auth middleware
	// reads any Redis key a bearer names as a session, and a temp link's key is computable from its token.
	attachmentTempLinkValuePrefix = "attachment-temp-link-v1:"
)

// attachmentTempLink is what Redis keeps for one link; the access check happened when it was issued.
type attachmentTempLink struct {
	Kind         string    `json:"kind"`
	IdUser       int64     `json:"idUser"`
	IdAttachment uuid.UUID `json:"idAttachment"`
	IdIssue      int64     `json:"idIssue"`
	FileName     string    `json:"fileName"`
}

// AttachmentTempLinkService issues one-time links to download or upload an attachment. Access is
// checked when a link is issued; redeeming it needs no bearer and spends it.
type AttachmentTempLinkService struct {
	cache       *redis.Client
	attachments *AttachmentService
	users       UserLoader
}

func NewAttachmentTempLinkService(cache *redis.Client, attachments *AttachmentService, users UserLoader) *AttachmentTempLinkService {
	return &AttachmentTempLinkService{cache: cache, attachments: attachments, users: users}
}

// AttachmentTempLinkKey is the Redis key of a temp link. It holds a hash, so the raw token is never stored.
func AttachmentTempLinkKey(token string) string {
	sum := sha256.Sum256([]byte(token))
	return attachmentTempLinkKeyPrefix + hex.EncodeToString(sum[:])
}

// AttachmentMarkdown is the link the tracker recognises as an attachment of a description or a message.
func AttachmentMarkdown(attachment *model.Attachment) string {
	name := strings.Map(func(character rune) rune {
		switch character {
		case '[', ']', '`', '\n', '\r':
			return -1
		}
		return character
	}, attachment.FileName)
	if name == "" {
		name = attachmentFallbackFileName
	}
	link := fmt.Sprintf("[%s](attachment:%s)", name, attachment.IdAttachment)
	if strings.HasPrefix(attachment.MimeType, "image/") {
		return "!" + link
	}
	return link
}

// AttachmentLocalName is a file name that is safe to use unquoted in a shell command.
func AttachmentLocalName(fileName string) string {
	name := strings.Map(func(character rune) rune {
		if isLocalNameRune(character) {
			return character
		}
		return '_'
	}, fileName)
	name = strings.TrimLeft(name, ".-")
	if utf8.RuneCountInString(name) > attachmentLocalNameMaxRunes {
		name = string([]rune(name)[:attachmentLocalNameMaxRunes])
	}
	if name == "" {
		return attachmentFallbackFileName
	}
	return name
}

func isLocalNameRune(character rune) bool {
	switch {
	case character >= 'a' && character <= 'z', character >= 'A' && character <= 'Z', character >= '0' && character <= '9':
		return true
	case character == '.', character == '_', character == '-':
		return true
	default:
		return false
	}
}

func (s *AttachmentTempLinkService) IssueDownload(ctx context.Context, user model.User, idAttachment uuid.UUID) (*model.AttachmentTempLinkRes, error) {
	attachment, err := s.attachments.Stat(ctx, user, idAttachment)
	if err != nil {
		return nil, err
	}
	tempLink, err := s.issue(ctx, attachmentTempLink{Kind: attachmentTempLinkKindDown, IdUser: user.IdUser, IdAttachment: idAttachment})
	if err != nil {
		return nil, err
	}
	attachmentRes := attachment.ToRes()
	tempLink.Attachment = &attachmentRes
	tempLink.LocalName = AttachmentLocalName(attachment.FileName)
	return tempLink, nil
}

func (s *AttachmentTempLinkService) IssueUpload(ctx context.Context, user model.User, idIssue int64, fileName string) (*model.AttachmentTempLinkRes, error) {
	if scope, ok := extctx.GetRunScope(ctx); ok && !scope.HasAgentAccess {
		return nil, errs.ErrForbidden
	}
	if fileName == "" {
		return nil, errs.ErrBadRequest.WithMessage("fileName is required")
	}
	if err := s.attachments.CheckUploadAccess(ctx, user, model.AttachmentScope{IdIssue: &idIssue}); err != nil {
		return nil, err
	}
	return s.issue(ctx, attachmentTempLink{
		Kind:     attachmentTempLinkKindUp,
		IdUser:   user.IdUser,
		IdIssue:  idIssue,
		FileName: sanitizeAttachmentFileName(fileName),
	})
}

func (s *AttachmentTempLinkService) RedeemDownload(ctx context.Context, token string) (*model.Attachment, io.ReadCloser, error) {
	tempLink, err := s.take(ctx, token, attachmentTempLinkKindDown)
	if err != nil {
		return nil, nil, err
	}
	issuer, err := s.issuer(ctx, tempLink)
	if err != nil {
		return nil, nil, err
	}
	return s.attachments.Open(ctx, *issuer, tempLink.IdAttachment)
}

func (s *AttachmentTempLinkService) RedeemUpload(ctx context.Context, token string, body io.Reader) (*model.Attachment, error) {
	tempLink, err := s.take(ctx, token, attachmentTempLinkKindUp)
	if err != nil {
		return nil, err
	}
	issuer, err := s.issuer(ctx, tempLink)
	if err != nil {
		return nil, err
	}
	content, err := io.ReadAll(body)
	var maxBytesErr *http.MaxBytesError
	if errors.As(err, &maxBytesErr) {
		return nil, errs.ErrAttachmentTooLarge
	}
	if err != nil {
		// The client stopped sending or the connection broke: its request, not a server fault.
		return nil, errs.ErrBadRequest.WithMessage("upload body could not be read")
	}
	if len(content) == 0 {
		return nil, errs.ErrBadRequest.WithMessage("empty file")
	}
	return s.attachments.Upload(ctx, *issuer, AttachmentUpload{
		Scope:    model.AttachmentScope{IdIssue: &tempLink.IdIssue},
		FileName: tempLink.FileName,
		Size:     int64(len(content)),
		Content:  bytes.NewReader(content),
	})
}

func (s *AttachmentTempLinkService) issue(ctx context.Context, tempLink attachmentTempLink) (*model.AttachmentTempLinkRes, error) {
	tokenBytes := make([]byte, attachmentTempLinkTokenBytes)
	if _, err := rand.Read(tokenBytes); err != nil {
		return nil, fmt.Errorf("generating attachment temp link: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(tokenBytes)
	value, err := json.Marshal(tempLink)
	if err != nil {
		return nil, fmt.Errorf("encoding attachment temp link: %w", err)
	}
	stored := attachmentTempLinkValuePrefix + string(value)
	if err := s.cache.Set(ctx, AttachmentTempLinkKey(token), stored, constants.AttachmentTempLinkTTL).Err(); err != nil {
		return nil, fmt.Errorf("storing attachment temp link: %w", err)
	}
	return &model.AttachmentTempLinkRes{
		Path:             constants.AttachmentTempLinkPathPrefix + token,
		ExpiresInSeconds: int(constants.AttachmentTempLinkTTL.Seconds()),
	}, nil
}

// issuer loads the user a temp link was issued to. Redeeming goes through the same access check as
// any download or upload, so access lost since the link was issued refuses it.
func (s *AttachmentTempLinkService) issuer(ctx context.Context, tempLink *attachmentTempLink) (*model.User, error) {
	user, err := s.users.LoadUser(ctx, tempLink.IdUser)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errs.ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("loading the user of an attachment temp link: %w", err)
	}
	return user, nil
}

// take spends a temp link before anything else, so every redeem attempt uses it up.
func (s *AttachmentTempLinkService) take(ctx context.Context, token, kind string) (*attachmentTempLink, error) {
	stored, err := s.cache.GetDel(ctx, AttachmentTempLinkKey(token)).Result()
	if errors.Is(err, redis.Nil) {
		return nil, errs.ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("reading attachment temp link: %w", err)
	}
	value, isTempLink := strings.CutPrefix(stored, attachmentTempLinkValuePrefix)
	if !isTempLink {
		return nil, errs.ErrNotFound
	}
	var tempLink attachmentTempLink
	if err := json.Unmarshal([]byte(value), &tempLink); err != nil || tempLink.Kind != kind {
		return nil, errs.ErrNotFound
	}
	return &tempLink, nil
}
