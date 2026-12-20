package controller

import (
	"mime"
	"net/http"
	"strconv"

	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// AttachmentTempLinkController hands out one-time attachment links and redeems them. Issuing needs
// a bearer and checks access; redeeming needs only the temp link.
type AttachmentTempLinkController struct {
	tempLinks   *service.AttachmentTempLinkService
	attachments *service.AttachmentService
}

func NewAttachmentTempLinkController(
	tempLinks *service.AttachmentTempLinkService,
	attachments *service.AttachmentService,
) *AttachmentTempLinkController {
	return &AttachmentTempLinkController{tempLinks: tempLinks, attachments: attachments}
}

// uploadTempLinkBodyMaxBytes bounds the JSON of an upload-temp-link request; it holds only a file name.
const uploadTempLinkBodyMaxBytes = 16 << 10

type uploadTempLinkReq struct {
	FileName string `json:"fileName"`
}

func (ctrl *AttachmentTempLinkController) IssueDownloadTempLink(c *gin.Context) {
	idAttachment, err := uuid.Parse(c.Param("id"))
	if err != nil {
		ResponseErr(c, errs.ErrBadRequest.WithMessage("invalid attachment id"))
		return
	}
	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)
	tempLink, err := ctrl.tempLinks.IssueDownload(ctx, user, idAttachment)
	if err != nil {
		ResponseErr(c, err)
		return
	}
	ResponseOk(c, tempLink)
}

func (ctrl *AttachmentTempLinkController) IssueUploadTempLink(c *gin.Context) {
	idIssue, err := strconv.ParseInt(c.Param("idIssue"), 10, 64)
	if err != nil {
		ResponseErr(c, errs.ErrBadRequest)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, uploadTempLinkBodyMaxBytes)
	var req uploadTempLinkReq
	if err = c.ShouldBindJSON(&req); err != nil {
		ResponseErr(c, errs.ErrBadRequest.WithMessage("invalid request body"))
		return
	}
	ctx := c.Request.Context()
	user, _ := extctx.GetUser(ctx)
	tempLink, err := ctrl.tempLinks.IssueUpload(ctx, user, idIssue, req.FileName)
	if err != nil {
		ResponseErr(c, err)
		return
	}
	ResponseOk(c, tempLink)
}

func (ctrl *AttachmentTempLinkController) RedeemDownload(c *gin.Context) {
	attachment, content, err := ctrl.tempLinks.RedeemDownload(c.Request.Context(), c.Param("token"))
	if err != nil {
		ResponseErr(c, err)
		return
	}
	defer func() { _ = content.Close() }()
	// Always a download: the link is public, so an SVG shown inline would run on the tracker's origin.
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": attachment.FileName})
	serveAttachment(c, attachment, content, disposition, "no-store")
}

func (ctrl *AttachmentTempLinkController) RedeemUpload(c *gin.Context) {
	maxSize := ctrl.attachments.MaxSizeBytes()
	// Both refused before the temp link is looked at, so they do not spend it: without Content-Length
	// an oversize body would be found only while reading, after the temp link is gone.
	if c.Request.ContentLength < 0 {
		ResponseErr(c, errs.ErrContentLengthRequired)
		return
	}
	if c.Request.ContentLength > maxSize {
		ResponseErr(c, errs.ErrAttachmentTooLarge)
		return
	}
	body := http.MaxBytesReader(c.Writer, c.Request.Body, maxSize)
	attachment, err := ctrl.tempLinks.RedeemUpload(c.Request.Context(), c.Param("token"), body)
	if err != nil {
		ResponseErr(c, err)
		return
	}
	ResponseOk(c, model.AttachmentUploadedRes{
		AttachmentRes: attachment.ToRes(),
		Markdown:      service.AttachmentMarkdown(attachment),
	})
}
