package aimodel

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// catalogJson is a complete catalog; extra replaces the models of the ollama-cloud provider and
// other is spliced in as a further provider.
func catalogJson(ollamaCloud, other string) []byte {
	return []byte(`{
		"ollama-cloud": {"models": {` + ollamaCloud + `}},
		"anthropic": {"models": {"claude-x": {"reasoning": true, "reasoning_options": [{"type": "effort", "values": ["low", "medium", "high", "xhigh", "max"]}]}}},
		"google": {"models": {"gemini-x": {"reasoning": true, "reasoning_options": [{"type": "effort", "values": ["minimal", "low", "medium", "high"]}]}}},
		"openai": {"models": {"gpt-4o": {"reasoning": false}}}` + other + `
	}`)
}

func snapshotOf(t *testing.T, catalogBody []byte) Snapshot {
	t.Helper()
	catalog, err := ParseCatalog(catalogBody)
	require.NoError(t, err)
	return catalog.Snapshot()
}

func modelByName(t *testing.T, snapshot Snapshot, name string) Model {
	t.Helper()
	for _, aiModel := range snapshot.Models {
		if aiModel.Name == name {
			return aiModel
		}
	}
	t.Fatalf("model %q is not in the snapshot", name)
	return Model{}
}

func TestName(t *testing.T) {
	assert.Equal(t, "gpt-4o", Name("openrouter/openai/GPT-4o"))
	assert.Equal(t, "claude-opus-5-5", Name("claude-opus-5-5"))
}

func TestSnapshotReadsTheEffortsOfAModel(t *testing.T) {
	tests := []struct {
		name    string
		options string
		want    []string
	}{
		{"levels in the order of our scale", `"reasoning_options": [{"type": "effort", "values": ["max", "low", "high"]}]`, []string{"low", "high", "max"}},
		{"levels outside our scale are dropped", `"reasoning_options": [{"type": "effort", "values": ["none", "minimal", "medium", "xhigh"]}]`, []string{"medium"}},
		{"levels win over a toggle and a budget", `"reasoning_options": [{"type": "toggle"}, {"type": "effort", "values": ["high"]}, {"type": "budget_tokens"}]`, []string{"high"}},
		{"only a toggle means nothing to choose", `"reasoning_options": [{"type": "toggle"}]`, []string{}},
		{"a token budget is unknown", `"reasoning_options": [{"type": "toggle"}, {"type": "budget_tokens", "min": 1024}]`, nil},
		{"empty options are unknown", `"reasoning_options": []`, nil},
		{"missing options are unknown", `"id": "m"`, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			snapshot := snapshotOf(t, catalogJson(`"m": {"reasoning": true, `+tt.options+`}`, ""))
			assert.Equal(t, tt.want, modelByName(t, snapshot, "m").Efforts)
		})
	}
}

func TestSnapshotTakesThinkingFromEveryProviderButEffortsFromFour(t *testing.T) {
	snapshot := snapshotOf(t, catalogJson(
		`"gpt-oss": {"reasoning": false}, "glm": {"reasoning": true, "reasoning_options": [{"type": "effort", "values": ["low", "high"]}]}`,
		`, "openrouter": {"models": {
			"openai/GPT-oss": {"reasoning": true, "reasoning_options": [{"type": "effort", "values": ["low"]}]},
			"z/glm": {"reasoning": true, "reasoning_options": [{"type": "toggle"}]},
			"meta/llama": {}
		}}`,
	))

	assert.Equal(t, Model{Name: "gpt-oss", IsThinking: true}, modelByName(t, snapshot, "gpt-oss"))
	assert.Equal(t, []string{"low", "high"}, modelByName(t, snapshot, "glm").Efforts)
	assert.Empty(t, snapshot.Conflicts)
	names := make([]string, len(snapshot.Models))
	for i, aiModel := range snapshot.Models {
		names[i] = aiModel.Name
	}
	assert.Equal(t, []string{"claude-x", "gemini-x", "glm", "gpt-4o", "gpt-oss"}, names, "sorted, without a model that does not say whether it reasons")
}

func TestSnapshotReportsProvidersThatDisagree(t *testing.T) {
	snapshot := snapshotOf(t, catalogJson(
		`"claude-x": {"reasoning": true, "reasoning_options": [{"type": "effort", "values": ["low"]}]}, "gemini-x": {"reasoning": true}`, ""))

	assert.Nil(t, modelByName(t, snapshot, "claude-x").Efforts)
	assert.Equal(t, []Conflict{{Name: "claude-x", Providers: []string{"anthropic", "ollama-cloud"}}}, snapshot.Conflicts)
	assert.Equal(t, []string{"low", "medium", "high"}, modelByName(t, snapshot, "gemini-x").Efforts, "a known list wins over an unknown one")
}

func TestParseCatalogRefusesAnIncompleteCatalog(t *testing.T) {
	tests := map[string]string{
		"not json":            `<html>`,
		"missing provider":    `{"ollama-cloud": {"models": {"m": {}}}, "anthropic": {"models": {"m": {}}}, "google": {"models": {"m": {}}}}`,
		"provider is empty":   string(catalogJson("", "")),
		"catalog is an array": `[]`,
	}
	for name, body := range tests {
		t.Run(name, func(t *testing.T) {
			_, err := ParseCatalog([]byte(body))
			assert.Error(t, err)
		})
	}
}

func TestMigrationKeepsNewerRowsAndHasAnEmptyDown(t *testing.T) {
	at := time.Date(2026, 11, 9, 5, 7, 3, 0, time.UTC)
	migration, err := Snapshot{Models: []Model{
		{Name: "gpt-4o"},
		{Name: "kimi", IsThinking: true, Efforts: []string{}},
		{Name: "o'brien", IsThinking: true, Efforts: []string{"low", "high"}},
	}}.Migration(at)

	require.NoError(t, err)
	assert.Equal(t, `-- +goose Up
INSERT INTO agent.ai_model (name, is_thinking, efforts, updated_at)
SELECT name, is_thinking, efforts::text[], '2026-11-09T05:07:03Z'::timestamptz
FROM (VALUES
    ('gpt-4o', false, NULL),
    ('kimi', true, '{}'),
    ('o''brien', true, '{low,high}')
) AS snapshot (name, is_thinking, efforts)
ON CONFLICT (name) DO UPDATE
SET is_thinking = EXCLUDED.is_thinking, efforts = EXCLUDED.efforts, updated_at = EXCLUDED.updated_at
WHERE agent.ai_model.updated_at < EXCLUDED.updated_at;

-- +goose Down
`, migration)
	assert.Equal(t, "20261109050703_ai_model_snapshot.sql", MigrationFileName(at))
}

func TestMigrationRefusesConflicts(t *testing.T) {
	_, err := Snapshot{
		Models:    []Model{{Name: "claude-x", IsThinking: true}},
		Conflicts: []Conflict{{Name: "claude-x", Providers: []string{"anthropic", "ollama-cloud"}}},
	}.Migration(time.Now())

	require.Error(t, err)
	assert.Contains(t, err.Error(), "claude-x")
	assert.Contains(t, err.Error(), "anthropic")
	assert.Contains(t, err.Error(), "ollama-cloud")
}
