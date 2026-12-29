package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const testCatalog = `{
	"ollama-cloud": {"models": {"glm": {"reasoning": true, "reasoning_options": [{"type": "effort", "values": ["low", "max"]}]}}},
	"anthropic": {"models": {"claude": {"reasoning": true}}},
	"google": {"models": {"gemini": {"reasoning": true}}},
	"openai": {"models": {"gpt": {"reasoning": false}}}
}`

func TestSyncModelsWritesAMigrationWithoutADatabase(t *testing.T) {
	t.Setenv("DATABASE_HOST", "no-such-host.invalid")
	source := filepath.Join(t.TempDir(), "api.json")
	require.NoError(t, os.WriteFile(source, []byte(testCatalog), 0o600))
	dir := t.TempDir()

	var out bytes.Buffer
	require.NoError(t, syncModels(t.Context(), []string{"--source", source, "--migration", dir}, &out))

	files, err := filepath.Glob(filepath.Join(dir, "*_ai_model_snapshot.sql"))
	require.NoError(t, err)
	require.Len(t, files, 1)
	migration, err := os.ReadFile(files[0])
	require.NoError(t, err)
	assert.Contains(t, string(migration), "('glm', true, '{low,max}')")
	assert.Contains(t, out.String(), files[0])
}

func TestSyncModelsRefusesABadCatalog(t *testing.T) {
	source := filepath.Join(t.TempDir(), "api.json")
	require.NoError(t, os.WriteFile(source, []byte(`{"openai": {"models": {}}}`), 0o600))
	dir := t.TempDir()

	assert.Error(t, syncModels(t.Context(), []string{"--source", source, "--migration", dir}, &bytes.Buffer{}))
	assert.Error(t, syncModels(t.Context(), []string{"--unknown"}, &bytes.Buffer{}))
	assert.Error(t, syncModels(t.Context(), []string{"extra"}, &bytes.Buffer{}))

	files, err := os.ReadDir(dir)
	require.NoError(t, err)
	assert.Empty(t, files)
}
