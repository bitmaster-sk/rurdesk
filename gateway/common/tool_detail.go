package common

import (
	"bytes"
	"encoding/json"
	"unicode/utf8"
)

// ToolDetailMaxBytes caps the detail of every tool call except a shell command.
const ToolDetailMaxBytes = 400

const toolDetailTruncatedMarker = "…"

// TruncateToolDetail keeps at most maxBytes bytes of value, cut on a rune
// boundary, and marks a cut with an ellipsis.
func TruncateToolDetail(value string, maxBytes int) string {
	if len(value) <= maxBytes {
		return value
	}
	cut := maxBytes
	for cut > 0 && !utf8.RuneStart(value[cut]) {
		cut--
	}
	return value[:cut] + toolDetailTruncatedMarker
}

// CompactJson encodes value as one line of JSON without HTML escaping; it
// returns an empty string when value cannot be encoded.
func CompactJson(value any) string {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		return ""
	}
	return string(bytes.TrimSuffix(buffer.Bytes(), []byte("\n")))
}
