// Package aimodel turns the models.dev catalog into the rows of agent.ai_model.
package aimodel

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
)

// The same model name can have other levels at a reseller, so only these providers decide the efforts.
var effortProviders = []string{"anthropic", "google", "ollama-cloud", "openai"}

// Model is one row of the snapshot. Efforts is nil when the levels are unknown and empty when the model
// has none to choose from.
type Model struct {
	Name       string   `json:"name"`
	IsThinking bool     `json:"is_thinking"`
	Efforts    []string `json:"efforts"`
}

// Conflict names a model whose providers list different levels.
type Conflict struct {
	Name      string
	Providers []string
}

func (c Conflict) String() string {
	return fmt.Sprintf("%s (%s)", c.Name, strings.Join(c.Providers, ", "))
}

type Snapshot struct {
	Models    []Model
	Conflicts []Conflict
}

type Catalog map[string]catalogProvider

type catalogProvider struct {
	Models map[string]catalogModel `json:"models"`
}

type catalogModel struct {
	IsReasoning      *bool           `json:"reasoning"`
	ReasoningOptions json.RawMessage `json:"reasoning_options"`
}

type reasoningOption struct {
	Type   string `json:"type"`
	Values []any  `json:"values"`
}

// Name is the key of a model in agent.ai_model: the last path segment in lowercase.
func Name(id string) string {
	return strings.ToLower(id[strings.LastIndex(id, "/")+1:])
}

// ParseCatalog refuses a catalog without models of every provider that decides the efforts.
func ParseCatalog(body []byte) (Catalog, error) {
	var catalog Catalog
	if err := json.Unmarshal(body, &catalog); err != nil {
		return nil, fmt.Errorf("parsing the model catalog: %w", err)
	}
	for _, provider := range effortProviders {
		if len(catalog[provider].Models) == 0 {
			return nil, fmt.Errorf("the model catalog has no models of %s", provider)
		}
	}
	return catalog, nil
}

func (c Catalog) Snapshot() Snapshot {
	isThinkingByName := map[string]bool{}
	for _, provider := range c {
		for id, listed := range provider.Models {
			if listed.IsReasoning != nil {
				isThinkingByName[Name(id)] = isThinkingByName[Name(id)] || *listed.IsReasoning
			}
		}
	}
	effortsByName, conflicts := c.effortsByName()

	snapshot := Snapshot{Models: make([]Model, 0, len(isThinkingByName)), Conflicts: conflicts}
	for name, isThinking := range isThinkingByName {
		snapshot.Models = append(snapshot.Models, Model{Name: name, IsThinking: isThinking, Efforts: effortsByName[name]})
	}
	slices.SortFunc(snapshot.Models, func(left, right Model) int { return strings.Compare(left.Name, right.Name) })
	return snapshot
}

func (c Catalog) effortsByName() (map[string][]string, []Conflict) {
	effortsByName := map[string][]string{}
	providersByName := map[string][]string{}
	isConflictByName := map[string]bool{}
	for _, provider := range effortProviders {
		for id, listed := range c[provider].Models {
			efforts := listed.efforts()
			if efforts == nil {
				continue
			}
			name := Name(id)
			if known, ok := effortsByName[name]; ok && !slices.Equal(known, efforts) {
				isConflictByName[name] = true
			}
			effortsByName[name] = efforts
			if !slices.Contains(providersByName[name], provider) {
				providersByName[name] = append(providersByName[name], provider)
			}
		}
	}

	var conflicts []Conflict
	for name := range isConflictByName {
		delete(effortsByName, name)
		conflicts = append(conflicts, Conflict{Name: name, Providers: providersByName[name]})
	}
	slices.SortFunc(conflicts, func(left, right Conflict) int { return strings.Compare(left.Name, right.Name) })
	return effortsByName, conflicts
}

func (m catalogModel) efforts() []string {
	var options []reasoningOption
	if len(m.ReasoningOptions) == 0 || json.Unmarshal(m.ReasoningOptions, &options) != nil || len(options) == 0 {
		return nil
	}
	isOnlyToggle := true
	for _, option := range options {
		if option.Type == "effort" && len(option.Values) > 0 {
			efforts := []string{}
			for _, effort := range constants.Efforts {
				if slices.Contains(option.Values, any(effort)) {
					efforts = append(efforts, effort)
				}
			}
			return efforts
		}
		isOnlyToggle = isOnlyToggle && option.Type == "toggle"
	}
	if isOnlyToggle {
		return []string{}
	}
	return nil
}

func MigrationFileName(at time.Time) string {
	return at.UTC().Format("20060102150405") + "_ai_model_snapshot.sql"
}

// Migration writes the snapshot as a goose migration. The conflicts must be settled first: a migration
// is reviewed, so it must not hide them.
func (s Snapshot) Migration(at time.Time) (string, error) {
	if len(s.Conflicts) > 0 {
		conflicts := make([]string, len(s.Conflicts))
		for i, conflict := range s.Conflicts {
			conflicts[i] = conflict.String()
		}
		return "", fmt.Errorf("providers list different efforts for %s", strings.Join(conflicts, "; "))
	}
	if len(s.Models) == 0 {
		return "", fmt.Errorf("the snapshot has no models")
	}
	rows := make([]string, len(s.Models))
	for i, aiModel := range s.Models {
		efforts := "NULL"
		if aiModel.Efforts != nil {
			efforts = "'{" + strings.Join(aiModel.Efforts, ",") + "}'"
		}
		rows[i] = fmt.Sprintf("    ('%s', %t, %s)", strings.ReplaceAll(aiModel.Name, "'", "''"), aiModel.IsThinking, efforts)
	}
	return fmt.Sprintf(`-- +goose Up
INSERT INTO agent.ai_model (name, is_thinking, efforts, updated_at)
SELECT name, is_thinking, efforts::text[], '%s'::timestamptz
FROM (VALUES
%s
) AS snapshot (name, is_thinking, efforts)
ON CONFLICT (name) DO UPDATE
SET is_thinking = EXCLUDED.is_thinking, efforts = EXCLUDED.efforts, updated_at = EXCLUDED.updated_at
WHERE agent.ai_model.updated_at < EXCLUDED.updated_at;

-- +goose Down
`, at.UTC().Format(time.RFC3339), strings.Join(rows, ",\n")), nil
}
