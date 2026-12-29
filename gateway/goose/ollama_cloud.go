package goose

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/bitmaster-sk/rurdesk/gateway/common"
	"github.com/rs/zerolog/log"
)

const (
	openAiProvider        = "openai"
	ollamaCloudHost       = "ollama.com"
	ollamaCloudProvider   = "rurdesk_ollama_cloud"
	openAiChatPath        = "chat/completions"
	openAiVersionSegment  = "/v1"
	openAiVersionChatPath = "v1/" + openAiChatPath
)

// openAiClientSettings are the variables only goose's built-in openai provider applies.
var openAiClientSettings = []string{"OPENAI_CUSTOM_HEADERS", "OPENAI_ORGANIZATION", "OPENAI_PROJECT"}

// providerDefinition is a goose custom provider file (custom_providers/<name>.json).
type providerDefinition struct {
	Name              string          `json:"name"`
	Engine            string          `json:"engine"`
	DisplayName       string          `json:"display_name"`
	ApiKeyEnv         string          `json:"api_key_env"`
	RequiresAuth      bool            `json:"requires_auth"`
	BaseUrl           string          `json:"base_url"`
	BasePath          string          `json:"base_path"`
	TimeoutSeconds    int             `json:"timeout_seconds,omitempty"`
	SupportsStreaming bool            `json:"supports_streaming"`
	DynamicModels     bool            `json:"dynamic_models"`
	PreservesThinking bool            `json:"preserves_thinking"`
	Models            []providerModel `json:"models"`
}

type providerModel struct {
	Name          string            `json:"name"`
	RequestParams map[string]string `json:"request_params"`
}

// prepareProvider returns the goose provider of the run. A confirmed effort for Ollama Cloud
// needs a provider definition of its own, because the built-in openai provider drops it.
func prepareProvider(configDir string, task common.Task) (string, error) {
	path := filepath.Join(configDir, "custom_providers", ollamaCloudProvider+".json")
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", fmt.Errorf("removing goose provider definition: %w", err)
	}
	if task.Model.Provider != openAiProvider || task.Effort == "" {
		return task.Model.Provider, nil
	}
	address, basePath, isOllamaCloud := ollamaCloudAddress()
	if !isOllamaCloud {
		return task.Model.Provider, nil
	}
	if reason := undeliveredEffortReason(task); reason != "" {
		log.Warn().Int64("idRun", task.IdRun).Str("model", task.Model.Name).Str("effort", task.Effort).
			Str("reason", reason).Msg("effort is not sent to Ollama Cloud")
		return task.Model.Provider, nil
	}

	content, err := json.MarshalIndent(providerDefinition{
		Name:              ollamaCloudProvider,
		Engine:            openAiProvider,
		DisplayName:       "Ollama Cloud",
		ApiKeyEnv:         "OPENAI_API_KEY",
		BaseUrl:           address,
		BasePath:          basePath,
		TimeoutSeconds:    openAiTimeoutSeconds(),
		SupportsStreaming: true,
		PreservesThinking: true,
		Models: []providerModel{{
			Name:          task.Model.Name,
			RequestParams: map[string]string{"reasoning_effort": task.Effort},
		}},
	}, "", "  ")
	if err != nil {
		return "", fmt.Errorf("encoding goose provider definition: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return "", fmt.Errorf("creating goose provider dir: %w", err)
	}
	if err := os.WriteFile(path, content, 0o600); err != nil {
		return "", fmt.Errorf("writing goose provider definition: %w", err)
	}
	return ollamaCloudProvider, nil
}

func undeliveredEffortReason(task common.Task) string {
	if !task.IsEffortConfirmed {
		return "the tracker does not know the effort levels of the model"
	}
	for _, name := range openAiClientSettings {
		if os.Getenv(name) != "" {
			return name + " is set"
		}
	}
	return ""
}

func openAiTimeoutSeconds() int {
	seconds, err := strconv.Atoi(strings.TrimSpace(os.Getenv("OPENAI_TIMEOUT")))
	if err != nil || seconds < 0 {
		return 0
	}
	return seconds
}

// ollamaCloudAddress resolves the chat URL and its path the way goose does and reports
// whether the URL points at Ollama Cloud.
func ollamaCloudAddress() (address, basePath string, isOllamaCloud bool) {
	base, defaultPath := openAiBase()
	parsed, err := url.Parse(base)
	if err != nil || !strings.EqualFold(parsed.Hostname(), ollamaCloudHost) {
		return "", "", false
	}
	chatPath, isSet := os.LookupEnv("OPENAI_BASE_PATH")
	if !isSet {
		chatPath = defaultPath
	}
	parsed = parsed.JoinPath(chatPath)
	return parsed.String(), strings.TrimPrefix(parsed.Path, "/"), true
}

// openAiBase returns the server URL without the version segment and the default path below it.
// OPENAI_HOST wins over OPENAI_BASE_URL.
func openAiBase() (base, defaultPath string) {
	if host, isSet := os.LookupEnv("OPENAI_HOST"); isSet {
		return host, openAiVersionChatPath
	}
	base = strings.TrimSpace(os.Getenv("OPENAI_BASE_URL"))
	if base != "" && !strings.Contains(base, "://") {
		base = "https://" + base
	}
	parsed, err := url.Parse(base)
	if err != nil {
		return "", ""
	}
	path := strings.TrimRight(parsed.Path, "/")
	prefix, isVersioned := strings.CutSuffix(path, openAiVersionSegment)
	parsed.Path = prefix
	if path == "" || isVersioned {
		return parsed.String(), openAiVersionChatPath
	}
	return parsed.String(), openAiChatPath
}
