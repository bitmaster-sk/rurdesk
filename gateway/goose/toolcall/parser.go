// Package toolcall parses tool invocations out of goose stream-json content blocks.
package toolcall

import (
	"bytes"
	"encoding/json"
	"strings"

	"github.com/bitmaster-sk/rurdesk/gateway/common"
)

const (
	developerExtension = "developer"
	shellTool          = "shell"
)

// Tried in order for a developer tool other than shell; a path comes before
// command so the text editor shows its file.
var detailArgKeys = []string{"path", "file_path", "filePath", "pattern", "query", "uri", "url", "command"}

type Call struct {
	Name       string
	Detail     string
	DetailKind common.DetailKind
}

// Aliases are tolerated so a goose rename does not zero the tool count.
func IsToolCall(blockType string) bool {
	switch blockType {
	case "toolRequest", "tool_request", "tool_use":
		return true
	}
	return false
}

// A bad shape yields a zero Call, never an error: the stream is telemetry.
func Parse(raw json.RawMessage) Call {
	if len(raw) == 0 {
		return Call{}
	}
	var block struct {
		Value struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		} `json:"value"`
	}
	if err := json.Unmarshal(raw, &block); err != nil {
		return Call{}
	}
	call := Call{Name: block.Value.Name}
	var arguments map[string]json.RawMessage
	if err := json.Unmarshal(block.Value.Arguments, &arguments); err != nil {
		return call
	}
	call.Detail, call.DetailKind = detail(call.Name, arguments)
	return call
}

func detail(name string, arguments map[string]json.RawMessage) (string, common.DetailKind) {
	tool, isDeveloper := developerTool(name)
	if tool == shellTool && isDeveloper {
		value, _ := stringArg(arguments, "command")
		return value, common.DetailCommand
	}
	if len(arguments) == 0 {
		return "", common.DetailShort
	}
	if isDeveloper {
		for _, key := range detailArgKeys {
			if value, ok := stringArg(arguments, key); ok {
				return value, common.DetailShort
			}
		}
	}
	return compactArguments(arguments), common.DetailShort
}

// developerTool strips the developer extension prefix; a tool of another
// extension is reported as not a developer tool.
func developerTool(name string) (string, bool) {
	extension, tool, isPrefixed := strings.Cut(name, "__")
	if !isPrefixed {
		return name, true
	}
	return tool, extension == developerExtension
}

// compactArguments decodes the arguments and encodes them again, so escapes
// such as \u003c read as the character.
func compactArguments(arguments map[string]json.RawMessage) string {
	decoded := make(map[string]any, len(arguments))
	for key, argument := range arguments {
		decoder := json.NewDecoder(bytes.NewReader(argument))
		decoder.UseNumber()
		var value any
		if err := decoder.Decode(&value); err != nil {
			return ""
		}
		decoded[key] = value
	}
	return common.CompactJson(decoded)
}

func stringArg(arguments map[string]json.RawMessage, key string) (string, bool) {
	argument, ok := arguments[key]
	if !ok {
		return "", false
	}
	var value string
	if err := json.Unmarshal(argument, &value); err != nil || value == "" {
		return "", false
	}
	return value, true
}
