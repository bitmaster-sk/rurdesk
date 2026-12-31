package report

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/stretchr/testify/require"
)

const draftDefinition = `{"v":1,"filters":[],"blocks":[{"id":"n","type":"number","title":"All","w":4,"query":{"entity":"issue","measure":{"op":"count"}}}]}`

func TestCheckDraft_ReturnsTheDefinition(t *testing.T) {
	for name, raw := range map[string]string{
		"object":           draftDefinition,
		"text with object": strconv.Quote("\n" + draftDefinition + "\n"),
	} {
		t.Run(name, func(t *testing.T) {
			definition, err := CheckDraft(json.RawMessage(raw))
			require.NoError(t, err)
			require.JSONEq(t, draftDefinition, string(definition))
		})
	}
}

func TestCheckDraft_Rejects(t *testing.T) {
	const notOneObject = "must be one JSON object"
	badBlocks := make([]string, 14)
	for i := range badBlocks {
		badBlocks[i] = fmt.Sprintf(`{"id":"b%d","type":"number","title":"x","w":5,"query":{"entity":"issue","measure":{"op":"count"}}}`, i)
	}
	cases := []struct {
		name, raw string
		status    int
		wants     []string
	}{
		{"code fence", strconv.Quote("```json\n" + draftDefinition + "\n```"), http.StatusBadRequest, []string{notOneObject, "code fence"}},
		{"text after", strconv.Quote(draftDefinition + "\nHere you are."), http.StatusBadRequest, []string{notOneObject}},
		{"two objects", strconv.Quote(draftDefinition + draftDefinition), http.StatusBadRequest, []string{notOneObject}},
		{"list", "[" + draftDefinition + "]", http.StatusBadRequest, []string{notOneObject}},
		{"list as text", strconv.Quote("[" + draftDefinition + "]"), http.StatusBadRequest, []string{notOneObject}},
		{"empty text", `""`, http.StatusBadRequest, []string{notOneObject}},
		{"null", `null`, http.StatusBadRequest, []string{notOneObject}},
		{"missing", ``, http.StatusBadRequest, []string{notOneObject}},
		{"wrapped", `{"definition":` + draftDefinition + `}`, http.StatusBadRequest, []string{"definition: is not a known key", "v: must be 1"}},
		{"every mistake", `{"v":1,"filters":[],"blocks":[` + strings.Join(badBlocks, ",") + `]}`, http.StatusBadRequest,
			[]string{"blocks[0].w: must be one of", "blocks[13].w: must be one of"}},
		{"version", `{"v":2,"filters":[],"blocks":[]}`, http.StatusUnprocessableEntity, nil},
		{"too large", `{"v":1,"filters":[],"blocks":[],"x":"` + strings.Repeat("x", constants.ReportMaxDefinitionBytes) + `"}`, http.StatusBadRequest,
			[]string{"must not exceed"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := CheckDraft(json.RawMessage(tc.raw))
			var failure *errs.Error
			require.True(t, errs.As(err, &failure))
			require.Equal(t, tc.status, failure.HttpStatus())
			for _, want := range tc.wants {
				require.Contains(t, failure.Message, want)
			}
			require.NotContains(t, failure.Message, "definition.")
			require.NotContains(t, failure.Message, "more")
		})
	}
}
