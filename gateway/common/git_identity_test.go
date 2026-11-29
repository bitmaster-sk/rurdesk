package common

import (
	"encoding/json"
	"os"
	"os/exec"
	"strings"
	"testing"
)

func TestGitIdentityEnv_CommitsAsTheAgentWhateverTheCloneSays(t *testing.T) {
	for _, tt := range []struct {
		name       string
		cloneName  string
		agentEmail string
		want       string
	}{
		{"no identity in git config", "", "agent-010@agents.local", "Agent 010 <agent-010@agents.local>"},
		{"another identity left in the clone", "AI Agent", "agent-010@agents.local", "Agent 010 <agent-010@agents.local>"},
		{"an agent without an email", "", "", "Agent 010 <>"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("HOME", t.TempDir())
			repoPath := t.TempDir()
			runIn := func(env []string, args ...string) string {
				t.Helper()
				cmd := exec.Command("git", args...)
				cmd.Dir, cmd.Env = repoPath, env
				out, err := cmd.CombinedOutput()
				if err != nil {
					t.Fatalf("git %v: %v\n%s", args, err, out)
				}
				return strings.TrimSpace(string(out))
			}
			runIn(os.Environ(), "init", "-q")
			if tt.cloneName != "" {
				runIn(os.Environ(), "config", "user.name", tt.cloneName)
				runIn(os.Environ(), "config", "user.email", "agent@example.com")
			}
			task := Task{AgentName: "Agent 010", AgentEmail: tt.agentEmail}

			runIn(append(os.Environ(), task.GitIdentityEnv()...), "commit", "-q", "--allow-empty", "-m", "x")

			if got := runIn(os.Environ(), "log", "-1", "--format=%an <%ae>|%cn <%ce>"); got != tt.want+"|"+tt.want {
				t.Errorf("author|committer = %q, want %q for both", got, tt.want)
			}
		})
	}
}

func TestGitIdentityEnv_NothingWithoutAnAgentName(t *testing.T) {
	if env := (Task{AgentEmail: "agent-010@agents.local"}).GitIdentityEnv(); len(env) != 0 {
		t.Errorf("env = %q, want none: an empty name makes every commit fail", env)
	}
}

func TestParseStageExecute_ReadsTheAgentIdentity(t *testing.T) {
	for _, tt := range []struct{ name, bundle, wantName, wantEmail string }{
		{"sent by the tracker", `{"agent":{"idUser":17,"name":"Agent 010","email":"agent-010@agents.local"}}`, "Agent 010", "agent-010@agents.local"},
		{"missing", `{}`, "", ""},
		{"null", `{"agent":null}`, "", ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			payload := `{"idTask":1,"stage":"implementation","runToken":"t","contextBundle":` + tt.bundle + `}`
			task, err := parseStageExecutePayload(WebhookEvent{IdRun: 7, Payload: json.RawMessage(payload)})
			if err != nil {
				t.Fatal(err)
			}
			if task.AgentName != tt.wantName || task.AgentEmail != tt.wantEmail {
				t.Errorf("agent = %q <%q>, want %q <%q>", task.AgentName, task.AgentEmail, tt.wantName, tt.wantEmail)
			}
		})
	}
}
