package common

import (
	"slices"
	"testing"
)

func TestSecretSet_RedactJson(t *testing.T) {
	secrets := NewSecretSet()
	secrets.Add("ghp_secret_token_1")
	secrets.Add("short")

	got := string(secrets.RedactJson([]byte(`{"text":"push https://x-token:ghp_secret_token_1@host failed, short"}`)))

	if want := `{"text":"push https://x-token:***@host failed, short"}`; got != want {
		t.Errorf("RedactJson = %s, want %s", got, want)
	}
}

func TestSecretSet_KeepsASecretWhileAnotherStageStillUsesIt(t *testing.T) {
	secrets := NewSecretSet()
	secrets.Add("ghp_shared_token_1")
	secrets.Add("ghp_shared_token_1")

	secrets.Remove("ghp_shared_token_1")
	if got := string(secrets.RedactJson([]byte(`"ghp_shared_token_1"`))); got != `"***"` {
		t.Errorf("after one of two stages ended: %s, want the token still masked", got)
	}

	secrets.Remove("ghp_shared_token_1")
	if got := string(secrets.RedactJson([]byte(`"ghp_shared_token_1"`))); got != `"ghp_shared_token_1"` {
		t.Errorf("after both stages ended: %s, want the token forgotten", got)
	}
}

func TestSecretSet_Redact(t *testing.T) {
	secrets := NewSecretSet()
	secrets.Add("ghp_secret_token_1")
	secrets.Add("short")

	got := secrets.Redact("curl -H 'Authorization: ghp_secret_token_1' short")

	if want := "curl -H 'Authorization: ***' short"; got != want {
		t.Errorf("Redact = %q, want %q", got, want)
	}
}

func TestSecretSet_MasksTheLongerOfTwoNestedSecretsWhole(t *testing.T) {
	// Repeated so the outcome does not depend on one lucky map iteration order.
	for range 50 {
		secrets := NewSecretSet()
		secrets.Add("token_12345")
		secrets.Add("prefix_token_12345_suffix")

		if got := secrets.Redact("x prefix_token_12345_suffix y"); got != "x *** y" {
			t.Fatalf("Redact = %q, want %q", got, "x *** y")
		}
		if got := string(secrets.RedactJson([]byte(`"prefix_token_12345_suffix"`))); got != `"***"` {
			t.Fatalf("RedactJson = %s, want %s", got, `"***"`)
		}
	}
}

func TestEnvSecrets(t *testing.T) {
	environ := []string{
		"PATH=/usr/bin",
		"MODELS=sonnet",
		"ANTHROPIC_API_KEY=sk-ant-123456789",
		"CLAUDE_CODE_OAUTH_TOKEN=oauth-123456789",
		"DB_PASSWORD=hunter2hunter2",
		"WEBHOOK_SECRET=whsec-123456789",
		"EMPTY_TOKEN=",
		"TOKEN_URL=https://example.test",
		"MALFORMED",
	}

	got := EnvSecrets(environ)

	want := []string{"sk-ant-123456789", "oauth-123456789", "hunter2hunter2", "whsec-123456789"}
	if !slices.Equal(got, want) {
		t.Errorf("EnvSecrets = %q, want %q", got, want)
	}
}
