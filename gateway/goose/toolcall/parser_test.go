package toolcall

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/bitmaster-sk/rurdesk/gateway/common"
)

func raw(name, args string) json.RawMessage {
	return json.RawMessage(`{"status":"success","value":{"name":"` + name + `","arguments":` + args + `}}`)
}

// A feed of identical `shell` lines says nothing, so the detail must identify the call.
func TestParse_Detail(t *testing.T) {
	heredoc := "cat > /tmp/b.json <<'EOF'\\n{\\\"a\\\": 1}\\nEOF\\ncurl -d @/tmp/b.json https://api.example.test"
	cases := []struct {
		name     string
		tool     string
		args     string
		want     string
		wantKind common.DetailKind
	}{
		{"shell command", "shell", `{"command":"rg --files src"}`, "rg --files src", common.DetailCommand},
		{"prefixed shell command", "developer__shell", `{"command":"rg --files src"}`, "rg --files src", common.DetailCommand},
		{"multi line shell command whole", "developer__shell", `{"command":"` + heredoc + `"}`, "cat > /tmp/b.json <<'EOF'\n{\"a\": 1}\nEOF\ncurl -d @/tmp/b.json https://api.example.test", common.DetailCommand},
		{"write path", "write", `{"path":"src/a.ts","content":"x"}`, "src/a.ts", common.DetailShort},
		{"edit path", "developer__edit", `{"path":"src/b.ts","before":"x","after":"y"}`, "src/b.ts", common.DetailShort},
		{"text editor shows the file, not its command", "developer__text_editor", `{"command":"view","path":"src/c.ts"}`, "src/c.ts", common.DetailShort},
		{"snake case path", "developer__read", `{"file_path":"src/a.ts"}`, "src/a.ts", common.DetailShort},
		{"search pattern", "developer__rg", `{"pattern":"hexToRgb"}`, "hexToRgb", common.DetailShort},
		{"developer tool without a known key", "developer__tree", `{"depth":2}`, `{"depth":2}`, common.DetailShort},
		{"mcp tool shows every argument", "tracker__search_issues", `{"query":"a<b && c>d","project_id":3}`, `{"project_id":3,"query":"a<b && c>d"}`, common.DetailShort},
		{"mcp tool with a message", "tracker__complete_stage", `{"message":"# Done\\nall good"}`, `{"message":"# Done\\nall good"}`, common.DetailShort},
		{"no arguments", "developer__shell", `{}`, "", common.DetailCommand},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			call := Parse(raw(tc.tool, tc.args))

			if call.Name != tc.tool {
				t.Errorf("Name = %q", call.Name)
			}
			if call.Detail != tc.want || call.DetailKind != tc.wantKind {
				t.Errorf("Detail = %q, %v; want %q, %v", call.Detail, call.DetailKind, tc.want, tc.wantKind)
			}
		})
	}
}

// A chained shell command runs past 160 runes, and cutting it hides what it did.
func TestParse_KeepsALongCommand(t *testing.T) {
	command := strings.Repeat("cat package.json && ", 300) + "ls"
	call := Parse(raw("developer__shell", `{"command":"`+command+`"}`))

	if call.Detail != command {
		t.Errorf("Detail = %q, want the whole command", call.Detail)
	}
}

// Malformed input must not panic or fail the run.
func TestParse_ToleratesBadShapes(t *testing.T) {
	cases := map[string]json.RawMessage{
		"empty":            nil,
		"not json":         json.RawMessage(`not json`),
		"missing value":    json.RawMessage(`{"status":"success"}`),
		"arguments as int": json.RawMessage(`{"value":{"name":"read","arguments":7}}`),
	}
	for name, block := range cases {
		t.Run(name, func(t *testing.T) {
			if call := Parse(block); call.Detail != "" {
				t.Errorf("Detail = %q, want empty", call.Detail)
			}
		})
	}
}

func TestIsToolCall(t *testing.T) {
	for _, blockType := range []string{"toolRequest", "tool_request", "tool_use"} {
		if !IsToolCall(blockType) {
			t.Errorf("%q must count as a tool call", blockType)
		}
	}
	for _, blockType := range []string{"text", "thinking", ""} {
		if IsToolCall(blockType) {
			t.Errorf("%q must not count as a tool call", blockType)
		}
	}
}
