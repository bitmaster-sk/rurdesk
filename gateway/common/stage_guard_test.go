package common

import (
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

const guardPluginDir = "plugins/rurdesk-guard"

type guardHook struct {
	Matcher string `json:"matcher"`
	Hooks   []struct {
		Command string `json:"command"`
	} `json:"hooks"`
}

func guardHookOf(t *testing.T, event string) guardHook {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(guardPluginDir, "hooks", "hooks.json"))
	if err != nil {
		t.Fatal(err)
	}
	var file struct {
		Hooks map[string][]guardHook `json:"hooks"`
	}
	if err := json.Unmarshal(data, &file); err != nil {
		t.Fatalf("hooks.json: %v", err)
	}
	rules := file.Hooks[event]
	if len(rules) != 1 || len(rules[0].Hooks) != 1 {
		t.Fatalf("%s = %+v, want one rule with one command", event, rules)
	}
	return rules[0]
}

// Each CLI names the plugin directory in its own variable.
func TestGuardHooksKeepTheAgentUntilItSubmits(t *testing.T) {
	pluginDir := filepath.Join(t.TempDir(), "with space", "rurdesk-guard")
	if err := os.CopyFS(pluginDir, os.DirFS(guardPluginDir)); err != nil {
		t.Fatal(err)
	}
	for cli, rootEnv := range map[string]string{"goose": "PLUGIN_ROOT", "claude": "CLAUDE_PLUGIN_ROOT"} {
		t.Run(cli, func(t *testing.T) {
			run := func(event, marker string) string {
				t.Helper()
				cmd := exec.Command("sh", "-c", guardHookOf(t, event).Hooks[0].Command)
				cmd.Env = append(os.Environ(), rootEnv+"="+pluginDir, StageMarkerEnv+"="+marker)
				cmd.Stdin = strings.NewReader(`{"session_id":"s1"}`)
				out, err := cmd.Output()
				if err != nil {
					t.Fatalf("%s: %v", event, err)
				}
				return string(out)
			}
			marker := filepath.Join(t.TempDir(), "marker")

			var decision struct{ Decision, Reason string }
			if out := run("Stop", marker); json.Unmarshal([]byte(out), &decision) != nil {
				t.Fatalf("Stop hook output is not JSON: %s", out)
			}
			if decision.Decision != "block" || !strings.Contains(decision.Reason, "tracker__complete_stage") {
				t.Errorf("decision = %+v, want a block that names the tool", decision)
			}
			run("PostToolUse", marker)
			if out := run("Stop", marker); out != "" {
				t.Errorf("the Stop hook blocked a submitted stage: %s", out)
			}
			if out := run("Stop", ""); out != "" {
				t.Errorf("the Stop hook blocked a run the gateway did not mark: %s", out)
			}
		})
	}
}

func TestGuardMarksOnlyCompleteStage(t *testing.T) {
	matcher := regexp.MustCompile(guardHookOf(t, "PostToolUse").Matcher)
	for tool, want := range map[string]bool{
		"tracker__complete_stage":      true,
		"mcp__tracker__complete_stage": true,
		"shell":                        false,
		"mcp__tracker__get_issue":      false,
	} {
		if got := matcher.MatchString(tool); got != want {
			t.Errorf("matcher on %q = %v, want %v", tool, got, want)
		}
	}
}

func TestResetStageMarker(t *testing.T) {
	const idTask = 987654
	marker, remove, err := ResetStageMarker(idTask)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(marker, nil, 0o600); err != nil {
		t.Fatal(err)
	}

	again, _, err := ResetStageMarker(idTask)
	if err != nil || again != marker {
		t.Fatalf("second attempt = %q, %v, want the same path", again, err)
	}
	if _, err := os.Stat(marker); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the marker of the earlier attempt is still there (%v)", err)
	}

	if err := os.WriteFile(marker, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	remove()
	if _, err := os.Stat(marker); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the marker outlived the run (%v)", err)
	}
}
