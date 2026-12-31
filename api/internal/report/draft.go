package report

import (
	"encoding/json"
	"strings"

	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
)

// CheckDefinition checks a definition the way a write does.
func (s *Service) CheckDefinition(definition json.RawMessage) error {
	tree, err := decodeTree(definition)
	if err != nil {
		return err
	}
	body := map[string]any{"definition": tree}
	if err := checkVersion(body); err != nil {
		return err
	}
	v := &definitionValidator{}
	v.definition(tree, &model.ReportDefinition{})
	return v.err()
}

// CheckDraft returns the definition an agent handed in.
func (s *Service) CheckDraft(raw json.RawMessage) (json.RawMessage, error) {
	return CheckDraft(raw)
}

// CheckDraft accepts one JSON object, or a text that holds it, and returns the object. The error
// text names every mistake, as an agent reads nothing else.
func CheckDraft(raw json.RawMessage) (json.RawMessage, error) {
	var text string
	if json.Unmarshal(raw, &text) == nil {
		raw = json.RawMessage(strings.TrimSpace(text))
	}
	tree, err := decodeTree(raw)
	definition, isObject := tree.(map[string]any)
	if err != nil || !isObject {
		return nil, errs.ErrReportDefinitionInvalid.WithMessage(
			"definition must be one JSON object, the report definition itself, with no code fence and no text around it")
	}
	if err := checkVersion(map[string]any{"definition": definition}); err != nil {
		return nil, err
	}
	v := &definitionValidator{}
	v.definition(definition, &model.ReportDefinition{})
	for i := range v.details {
		v.details[i].Path = strings.TrimPrefix(v.details[i].Path, "definition.")
	}
	return raw, v.errShowing(maxDetails)
}
