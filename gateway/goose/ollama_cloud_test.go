package goose

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/bitmaster-sk/rurdesk/gateway/common"
)

// setOpenAiEnv sets the OpenAI variables goose reads and unsets those not listed.
func setOpenAiEnv(t *testing.T, env map[string]string) {
	t.Helper()
	for _, name := range []string{
		"OPENAI_HOST", "OPENAI_BASE_URL", "OPENAI_BASE_PATH", "OPENAI_TIMEOUT",
		"OPENAI_CUSTOM_HEADERS", "OPENAI_ORGANIZATION", "OPENAI_PROJECT",
	} {
		t.Setenv(name, "")
		if value, isSet := env[name]; isSet {
			t.Setenv(name, value)
		} else if err := os.Unsetenv(name); err != nil {
			t.Fatal(err)
		}
	}
}

func ollamaCloudTask() common.Task {
	return common.Task{
		Model:  common.Model{Provider: "openai", Name: "glm-5.3"},
		Effort: "low", IsEffortConfirmed: true,
	}
}

func readOllamaCloudProvider(t *testing.T, configDir string) (string, map[string]any) {
	t.Helper()
	content, err := os.ReadFile(filepath.Join(configDir, "custom_providers", "rurdesk_ollama_cloud.json"))
	if err != nil {
		t.Fatalf("reading the provider definition: %v", err)
	}
	var definition map[string]any
	if err := json.Unmarshal(content, &definition); err != nil {
		t.Fatalf("provider definition is not JSON: %v", err)
	}
	return string(content), definition
}

func TestPrepareProvider_DescribesOllamaCloudWithTheEffort(t *testing.T) {
	setOpenAiEnv(t, map[string]string{"OPENAI_HOST": "https://ollama.com", "OPENAI_TIMEOUT": "900"})
	t.Setenv("OPENAI_API_KEY", "ollama-cloud-key")
	configDir := t.TempDir()

	provider, err := prepareProvider(configDir, ollamaCloudTask())
	if err != nil {
		t.Fatal(err)
	}

	if provider != "rurdesk_ollama_cloud" {
		t.Errorf("provider = %q", provider)
	}
	content, definition := readOllamaCloudProvider(t, configDir)
	for key, want := range map[string]any{
		"name": "rurdesk_ollama_cloud", "engine": "openai", "api_key_env": "OPENAI_API_KEY",
		"base_url": "https://ollama.com/v1/chat/completions", "base_path": "v1/chat/completions",
		"timeout_seconds": float64(900), "preserves_thinking": true,
	} {
		if definition[key] != want {
			t.Errorf("%s = %v, want %v", key, definition[key], want)
		}
	}
	models, _ := definition["models"].([]any)
	if len(models) != 1 {
		t.Fatalf("models = %v", definition["models"])
	}
	model, _ := models[0].(map[string]any)
	params, _ := model["request_params"].(map[string]any)
	if model["name"] != "glm-5.3" || params["reasoning_effort"] != "low" {
		t.Errorf("model = %v", model)
	}
	for _, unwanted := range []string{"context_limit", "ollama-cloud-key"} {
		if strings.Contains(content, unwanted) {
			t.Errorf("definition contains %q\n%s", unwanted, content)
		}
	}
}

func TestPrepareProvider_UsesTheAddressGooseWouldUse(t *testing.T) {
	tests := []struct {
		name string
		env  map[string]string
		// wantUrl is empty when the run must stay on the built-in provider.
		wantUrl string
	}{
		{"host", map[string]string{"OPENAI_HOST": "https://ollama.com/"}, "https://ollama.com/v1/chat/completions"},
		{"host with its own path", map[string]string{"OPENAI_HOST": "https://ollama.com", "OPENAI_BASE_PATH": "/api/openai"}, "https://ollama.com/api/openai"},
		{"base url with v1", map[string]string{"OPENAI_BASE_URL": "https://ollama.com/v1/"}, "https://ollama.com/v1/chat/completions"},
		{"base url with a prefix before v1", map[string]string{"OPENAI_BASE_URL": "https://ollama.com/proxy/v1"}, "https://ollama.com/proxy/v1/chat/completions"},
		{"base url without a path", map[string]string{"OPENAI_BASE_URL": "ollama.com"}, "https://ollama.com/v1/chat/completions"},
		{"base url with an unversioned path", map[string]string{"OPENAI_BASE_URL": "https://ollama.com/openai"}, "https://ollama.com/openai/chat/completions"},
		{"base url with its own path", map[string]string{"OPENAI_BASE_URL": "https://ollama.com/v1", "OPENAI_BASE_PATH": "custom/chat"}, "https://ollama.com/custom/chat"},
		{"base url with a query", map[string]string{"OPENAI_BASE_URL": "https://ollama.com/v1?tier=pro"}, "https://ollama.com/v1/chat/completions?tier=pro"},
		{"host wins over base url", map[string]string{"OPENAI_HOST": "https://ollama.com", "OPENAI_BASE_URL": "https://llm.example.org/v1"}, "https://ollama.com/v1/chat/completions"},
		{"another host wins over base url", map[string]string{"OPENAI_HOST": "https://llm.example.org", "OPENAI_BASE_URL": "https://ollama.com/v1"}, ""},
		{"lookalike host", map[string]string{"OPENAI_HOST": "https://ollama.com.example.org"}, ""},
		{"host only in the path", map[string]string{"OPENAI_BASE_URL": "https://example.org/ollama.com/v1"}, ""},
		{"no address", nil, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			setOpenAiEnv(t, tt.env)
			configDir := t.TempDir()

			provider, err := prepareProvider(configDir, ollamaCloudTask())
			if err != nil {
				t.Fatal(err)
			}

			if tt.wantUrl == "" {
				assertBuiltInProvider(t, configDir, provider)
				return
			}
			if _, definition := readOllamaCloudProvider(t, configDir); definition["base_url"] != tt.wantUrl {
				t.Errorf("base_url = %v, want %s", definition["base_url"], tt.wantUrl)
			}
		})
	}
}

func assertBuiltInProvider(t *testing.T, configDir, provider string) {
	t.Helper()
	if provider != "openai" {
		t.Errorf("provider = %q, want openai", provider)
	}
	if _, err := os.Stat(filepath.Join(configDir, "custom_providers", "rurdesk_ollama_cloud.json")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the provider definition exists (stat error %v)", err)
	}
}

func TestPrepareProvider_StaysOnTheBuiltInProviderAndDropsTheOldDefinition(t *testing.T) {
	tests := []struct {
		name string
		env  map[string]string
		edit func(task *common.Task)
	}{
		{"no effort", nil, func(task *common.Task) { task.Effort, task.IsEffortConfirmed = "", false }},
		{"unconfirmed effort", nil, func(task *common.Task) { task.IsEffortConfirmed = false }},
		{"custom headers", map[string]string{"OPENAI_CUSTOM_HEADERS": "X-Team=a"}, nil},
		{"organization", map[string]string{"OPENAI_ORGANIZATION": "org"}, nil},
		{"project", map[string]string{"OPENAI_PROJECT": "project"}, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			env := map[string]string{"OPENAI_HOST": "https://ollama.com"}
			setOpenAiEnv(t, env)
			configDir := t.TempDir()
			if _, err := prepareProvider(configDir, ollamaCloudTask()); err != nil {
				t.Fatal(err)
			}
			for name, value := range tt.env {
				t.Setenv(name, value)
			}
			task := ollamaCloudTask()
			if tt.edit != nil {
				tt.edit(&task)
			}

			provider, err := prepareProvider(configDir, task)
			if err != nil {
				t.Fatal(err)
			}

			assertBuiltInProvider(t, configDir, provider)
		})
	}
}

func TestPrepareProvider_KeepsOtherProviders(t *testing.T) {
	setOpenAiEnv(t, map[string]string{"OPENAI_HOST": "https://ollama.com"})
	task := ollamaCloudTask()
	task.Model.Provider = "anthropic"

	provider, err := prepareProvider(t.TempDir(), task)

	if err != nil || provider != "anthropic" {
		t.Errorf("provider = %q, error = %v", provider, err)
	}
}

func TestGooseAdapter_RunsOllamaCloudThroughItsOwnProvider(t *testing.T) {
	dir := t.TempDir()
	argsFile, envFile := filepath.Join(dir, "args.txt"), filepath.Join(dir, "env.txt")
	stub := filepath.Join(dir, "goose-stub.sh")
	script := "#!/bin/sh\n" + `printf '%s\n' "$@" > ` + argsFile + "\n" + "env > " + envFile + "\n" + "cat > /dev/null\n"
	if err := os.WriteFile(stub, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GOOSE_BINARY", stub)
	configHome := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", configHome)
	setOpenAiEnv(t, map[string]string{"OPENAI_HOST": "https://ollama.com"})
	task := ollamaCloudTask()
	task.IdRun, task.IdTask, task.Stage, task.WorktreePath = 7, 31, common.StageChat, t.TempDir()
	task.RunToken, task.Chat = testRunToken, &common.ChatContext{Mode: common.ChatModeReply}

	_, _ = newTestAdapter().Run(context.Background(), task)

	args, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(args), "--provider\nrurdesk_ollama_cloud\n--model\nglm-5.3\n") {
		t.Errorf("goose was not started with the Ollama Cloud provider\n%s", args)
	}
	env, err := os.ReadFile(envFile)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(env), "GOOSE_PROVIDER=rurdesk_ollama_cloud\n") {
		t.Errorf("GOOSE_PROVIDER is not the Ollama Cloud provider\n%s", env)
	}
	readOllamaCloudProvider(t, filepath.Join(configHome, "goose"))
}
