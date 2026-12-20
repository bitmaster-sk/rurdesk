package service

import (
	"strings"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/attachmenttext"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestAttachmentNames(t *testing.T) {
	localNames := map[string]string{
		"$(id).txt":              "__id_.txt",
		"../x":                   "_x",
		"-rf":                    "rf",
		"--.x":                   "x",
		"":                       "file",
		"ž.png":                  "_.png",
		strings.Repeat("a", 150): strings.Repeat("a", 100),
	}
	for input, want := range localNames {
		t.Run("local name "+input, func(t *testing.T) {
			require.Equal(t, want, AttachmentLocalName(input))
		})
	}

	idAttachment := uuid.New()
	markdowns := []struct {
		fileName string
		mimeType string
		want     string
	}{
		{"a]b.png", "image/png", "![ab.png](attachment:" + idAttachment.String() + ")"},
		{"doc.pdf", "application/pdf", "[doc.pdf](attachment:" + idAttachment.String() + ")"},
		{"a`b\nc\rd.txt", "text/plain; charset=utf-8", "[abcd.txt](attachment:" + idAttachment.String() + ")"},
		{"[]", "text/plain; charset=utf-8", "[file](attachment:" + idAttachment.String() + ")"},
	}
	for _, testCase := range markdowns {
		t.Run("markdown "+testCase.fileName, func(t *testing.T) {
			markdown := AttachmentMarkdown(&model.Attachment{IdAttachment: idAttachment, FileName: testCase.fileName, MimeType: testCase.mimeType})
			require.Equal(t, testCase.want, markdown)
			require.Equal(t, []uuid.UUID{idAttachment}, attachmenttext.ParseIds(markdown))
		})
	}
}
