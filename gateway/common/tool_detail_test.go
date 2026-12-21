package common

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestTruncateToolDetail(t *testing.T) {
	cases := []struct {
		name     string
		value    string
		maxBytes int
		want     string
	}{
		{name: "under the cap", value: "ls -la", maxBytes: 10, want: "ls -la"},
		{name: "exactly the cap", value: "0123456789", maxBytes: 10, want: "0123456789"},
		{name: "over the cap", value: "0123456789ab", maxBytes: 10, want: "0123456789…"},
		{name: "keeps newlines", value: "line one\nline two\nline three", maxBytes: 17, want: "line one\nline two…"},
		{name: "cut before a two-byte rune", value: "abcč", maxBytes: 4, want: "abc…"},
		{name: "cut inside an emoji", value: "ab😀cd", maxBytes: 4, want: "ab…"},
		{name: "empty", value: "", maxBytes: 4, want: ""},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			got := TruncateToolDetail(testCase.value, testCase.maxBytes)
			if got != testCase.want {
				t.Errorf("TruncateToolDetail(%q, %d) = %q, want %q", testCase.value, testCase.maxBytes, got, testCase.want)
			}
			if !utf8.ValidString(got) {
				t.Errorf("TruncateToolDetail(%q, %d) = %q is not valid UTF-8", testCase.value, testCase.maxBytes, got)
			}
		})
	}
}

func TestTruncateToolDetail_KeepsAtMostMaxBytesOfTheValue(t *testing.T) {
	value := strings.Repeat("č", 300)
	got := TruncateToolDetail(value, ToolDetailMaxBytes)
	kept := strings.TrimSuffix(got, "…")
	if kept == got {
		t.Fatalf("got %q, want a truncation marker", got)
	}
	if len(kept) > ToolDetailMaxBytes {
		t.Errorf("kept %d bytes, want at most %d", len(kept), ToolDetailMaxBytes)
	}
}

func TestCompactJson(t *testing.T) {
	cases := []struct {
		name  string
		value any
		want  string
	}{
		{name: "keeps html characters", value: map[string]any{"query": "a<b && c>d"}, want: `{"query":"a<b && c>d"}`},
		{name: "sorted keys, no trailing newline", value: map[string]any{"b": 1, "a": "x"}, want: `{"a":"x","b":1}`},
		{name: "nil", value: nil, want: "null"},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			if got := CompactJson(testCase.value); got != testCase.want {
				t.Errorf("CompactJson = %q, want %q", got, testCase.want)
			}
		})
	}
}
