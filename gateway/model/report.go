package model

import "encoding/json"

// ReportContext is the report a conversation is about, with the definition from the report editor.
type ReportContext struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Definition  json.RawMessage `json:"definition"`
}

type Project struct {
	Name string `json:"name"`
}
