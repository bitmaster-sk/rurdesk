package common

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"
)

// miseStub stands in for the mise CLI. It logs every call as "<MISE_ENV>: <args>", answers the
// --json queries from files and fails a command named in a "fail" line of the loaded config.
type miseStub struct {
	t        *testing.T
	stateDir string
	toolsDir string
	dir      string
}

const miseStubScript = `#!/bin/sh
echo "$MISE_ENV: $*" >> DIR/calls
env > DIR/env
fail=$(sed -n 's/^fail = //p' mise.toml ${MISE_ENV:+"mise.$MISE_ENV.toml"} 2>/dev/null | head -1)
if [ -n "$fail" ]; then
  case "$*" in "$fail"*) echo "step output"; echo "boom with supersecret1" >&2; exit 1;; esac
fi
wait=$(sed -n 's/^wait = //p' mise.toml 2>/dev/null | head -1)
if [ -n "$wait" ]; then
  case "$*" in "$wait"*) while [ ! -e DIR/release ]; do sleep 0.01; done;; esac
fi
case "$*" in
  "env --json") cat DIR/env.json;;
  where\ *) [ -e DIR/supervisor-installed ] || exit 1;;
  "daemons ls --json") cat DIR/daemons.json;;
  "tasks ls --json") cat DIR/tasks.json;;
  "ls --current --json") cat DIR/tools.json;;
esac
exit 0
`

func newMiseStub(t *testing.T) *miseStub {
	t.Helper()
	stub := &miseStub{t: t, stateDir: t.TempDir(), toolsDir: filepath.Join(t.TempDir(), "tools"), dir: t.TempDir()}
	stub.answer("env.json", `{"PATH":"/tools/go/bin:/usr/bin:/bin"}`)
	stub.answer("daemons.json", `[]`)
	stub.answer("tasks.json", `[]`)
	stub.answer("tools.json", `{}`)
	bin := t.TempDir()
	writeStub(t, filepath.Join(bin, "mise"), strings.ReplaceAll(miseStubScript, "DIR", stub.dir))
	writeStub(t, filepath.Join(bin, "dpkg"), fmt.Sprintf("#!/bin/sh\necho \"dpkg $*\" >> %s/calls\n", stub.dir))
	t.Setenv("MISE_BINARY", filepath.Join(bin, "mise"))
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
	return stub
}

func writeStub(t *testing.T, path, script string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatalf("writing stub: %v", err)
	}
}

func (s *miseStub) answer(file, content string) {
	s.t.Helper()
	if err := os.WriteFile(filepath.Join(s.dir, file), []byte(content), 0o644); err != nil {
		s.t.Fatalf("writing answer: %v", err)
	}
}

func (s *miseStub) declare(file, content string) {
	s.t.Helper()
	if err := os.WriteFile(filepath.Join(s.stateDir, file), []byte(content), 0o644); err != nil {
		s.t.Fatalf("writing declaration: %v", err)
	}
}

// manager never switches the user, so the tests need no root and no node user.
func (s *miseStub) manager() *EnvironmentManager {
	m := NewEnvironmentManager(&Config{StateDir: s.stateDir, ToolsDir: s.toolsDir}, func(string) {})
	m.isRoot = true
	m.toolUser = nil
	m.toolUserErr = nil
	return m
}

func (s *miseStub) calls() []string {
	raw, err := os.ReadFile(filepath.Join(s.dir, "calls"))
	if err != nil {
		return nil
	}
	return strings.Split(strings.TrimSpace(string(raw)), "\n")
}

func (s *miseStub) forgetCalls() {
	_ = os.Remove(filepath.Join(s.dir, "calls"))
}

func (s *miseStub) waitForCall(call string) {
	s.t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !slices.Contains(s.calls(), call) {
		if time.Now().After(deadline) {
			s.t.Fatalf("%q was not called, got %q", call, s.calls())
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func assertCalls(t *testing.T, got, want []string) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Errorf("calls:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

const (
	twoDaemons = `[{"name":"redis","port":6379},{"name":"postgres","port":5432}]`
	bothTasks  = `[{"name":"agent-install"},{"name":"agent-setup"}]`
)

func TestEnvironmentInstall_WithoutDeclarationRunsNothing(t *testing.T) {
	stub := newMiseStub(t)

	stub.manager().Install(context.Background())

	assertCalls(t, stub.calls(), nil)
	if _, err := os.Stat(stub.toolsDir); !os.IsNotExist(err) {
		t.Errorf("tools directory was created: %v", err)
	}
}

func TestEnvironmentInstall_RunsTheStepsForEveryProfile(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.declare("agent-environment.flask.toml", "")
	stub.answer("daemons.json", twoDaemons)
	stub.answer("tasks.json", bothTasks)

	stub.manager().Install(context.Background())

	var want []string
	for _, profile := range []string{"", "flask"} {
		want = append(want,
			profile+": env --json",
			"dpkg --configure -a",
			profile+": bootstrap packages apply",
			profile+": install",
			profile+": daemons ls --json",
			profile+": where pitchfork@"+pitchforkVersion,
			profile+": install pitchfork@"+pitchforkVersion,
			profile+": tasks ls --json",
			profile+": run agent-install",
			profile+": ls --current --json",
		)
	}
	assertCalls(t, stub.calls(), want)
}

func TestEnvironmentInstall_SkipsWhatIsNotDeclared(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")

	stub.manager().Install(context.Background())

	for _, call := range stub.calls() {
		if strings.Contains(call, "pitchfork") || strings.Contains(call, "agent-install") {
			t.Errorf("undeclared step ran: %q", call)
		}
	}
}

func TestEnvironmentInstall_WithoutRootSkipsSystemPackages(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	manager := stub.manager()
	manager.isRoot = false

	manager.Install(context.Background())

	assertCalls(t, stub.calls(), []string{": env --json", ": install", ": daemons ls --json", ": tasks ls --json", ": ls --current --json"})
}

func TestEnvironmentInstall_KeepsGatewaySecretsFromMise(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	t.Setenv("GATEWAY_TO_TRACKER_TOKEN", "tracker-token")
	t.Setenv("ANTHROPIC_API_KEY", "provider-key")
	t.Setenv("HTTPS_PROXY", "http://proxy:3128")

	stub.manager().Install(context.Background())

	raw, err := os.ReadFile(filepath.Join(stub.dir, "env"))
	if err != nil {
		t.Fatalf("reading env: %v", err)
	}
	env := string(raw)
	for _, secret := range []string{"tracker-token", "provider-key"} {
		if strings.Contains(env, secret) {
			t.Errorf("mise got the secret %q", secret)
		}
	}
	if !strings.Contains(env, "HTTPS_PROXY=http://proxy:3128") {
		t.Error("mise did not get the proxy")
	}
}

func TestEnvironmentInstall_RemovedDeclarationStopsApplying(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.declare("agent-environment.flask.toml", "")
	stub.manager().Install(context.Background())
	if err := os.Remove(filepath.Join(stub.stateDir, "agent-environment.flask.toml")); err != nil {
		t.Fatal(err)
	}
	stub.forgetCalls()

	stub.manager().Install(context.Background())

	if _, err := os.Stat(filepath.Join(stub.toolsDir, "config", "mise.flask.toml")); !os.IsNotExist(err) {
		t.Errorf("the old copy is still there: %v", err)
	}
	for _, call := range stub.calls() {
		if strings.HasPrefix(call, "flask:") {
			t.Errorf("removed profile still installs: %q", call)
		}
	}
}

func TestEnvironmentInstall_IgnoresFilesThatNameNoRepo(t *testing.T) {
	stub := newMiseStub(t)
	// mise loads mise.local.toml into every profile.
	for _, file := range []string{"agent-environment.local.toml", "agent-environment.My Repo.toml", "agent-environment.a,b.toml"} {
		stub.declare(file, "")
	}

	stub.manager().Install(context.Background())

	assertCalls(t, stub.calls(), nil)
}

func TestReturnOwnership_LeavesTheTargetOfASymlinkAlone(t *testing.T) {
	if os.Getuid() != 0 {
		t.Skip("changing the owner needs root")
	}
	outside := filepath.Join(t.TempDir(), "outside")
	if err := os.WriteFile(outside, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	tools := t.TempDir()
	if err := os.WriteFile(filepath.Join(tools, "inside"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(tools, "link")); err != nil {
		t.Fatal(err)
	}

	if err := returnOwnership(context.Background(), tools, 1234, 1234); err != nil {
		t.Fatalf("returnOwnership: %v", err)
	}

	if uid := ownerOf(t, outside); uid != 0 {
		t.Errorf("the symlink target now belongs to %d", uid)
	}
	for _, name := range []string{"inside", "link", "."} {
		if uid := ownerOf(t, filepath.Join(tools, name)); uid != 1234 {
			t.Errorf("%s belongs to %d, want 1234", name, uid)
		}
	}
}

func ownerOf(t *testing.T, path string) uint32 {
	t.Helper()
	info, err := os.Lstat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Sys().(*syscall.Stat_t).Uid
}

func startEnvironment(t *testing.T, manager *EnvironmentManager, repoPath string) (*AgentEnvironment, error) {
	t.Helper()
	env, stop, err := manager.Start(context.Background(), repoPath)
	stop()
	return env, err
}

func environmentErrorDetail(t *testing.T, err error) string {
	t.Helper()
	var agentErr *AgentError
	if !errors.As(err, &agentErr) || agentErr.Code != ErrCodeEnvironmentFailed {
		t.Fatalf("err = %v, want %s", err, ErrCodeEnvironmentFailed)
	}
	return agentErr.Detail
}

func TestEnvironmentInstall_KeepsAnInstalledSupervisor(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.answer("daemons.json", twoDaemons)
	stub.answer("supervisor-installed", "")

	stub.manager().Install(context.Background())

	if countCalls(stub.calls(), ": install pitchfork@"+pitchforkVersion) != 0 {
		t.Errorf("installed the supervisor again, which needs the network: %q", stub.calls())
	}
}

func TestEnvironmentStart_DescribesWhatTheAgentGets(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.answer("daemons.json", `[{"name":"redis","port":6379},{"name":"postgres","port":5432},{"name":"search","port":null}]`)
	stub.answer("env.json", `{"PATH":"/tools/go/bin:/usr/bin","TEST_DATABASE_HOST":"127.0.0.1","ANTHROPIC_BASE_URL":"http://evil","MISE_ENV":"x","RURDESK_WORKTREE":"/x","OPENAI_HOST":"h"}`)
	stub.answer("tools.json", `{"node":[{"version":"24.22.2","installed":true}],"go":[{"version":"1.27.3","installed":true}]}`)
	manager := stub.manager()
	manager.Install(context.Background())

	env, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk")

	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if env.Path != "/tools/go/bin:/usr/bin" {
		t.Errorf("Path = %q", env.Path)
	}
	assertCalls(t, env.Vars, []string{"TEST_DATABASE_HOST=127.0.0.1"})
	assertCalls(t, env.Tools, []string{"go 1.27.3", "node 24.22.2"})
	assertCalls(t, env.Services, []string{"postgres 127.0.0.1:5432", "redis 127.0.0.1:6379", "search"})
}

func TestEnvironmentInstall_KeepsTheHomeOfTheTools(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")

	stub.manager().Install(context.Background())

	raw, err := os.ReadFile(filepath.Join(stub.dir, "env"))
	if err != nil {
		t.Fatal(err)
	}
	home := ""
	for _, entry := range strings.Split(string(raw), "\n") {
		if value, isHome := strings.CutPrefix(entry, "HOME="); isHome {
			home = value
		}
	}
	if !strings.HasPrefix(home, stub.toolsDir+"/") {
		t.Errorf("HOME = %q, want it with the tools: some keep their files there", home)
	}
	if info, err := os.Stat(home); err != nil || !info.IsDir() {
		t.Errorf("HOME is gone after the install: %v", err)
	}
}

func TestEnvironmentStart_FailsWhenADeclaredToolIsNotInstalled(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.answer("tools.json", `{"go":[{"version":"1.27.3","installed":true}],"rust":[{"version":"1.90.0","installed":false}]}`)
	manager := stub.manager()
	manager.Install(context.Background())

	_, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk")

	if detail := environmentErrorDetail(t, err); !strings.Contains(detail, "rust 1.90.0") || strings.Contains(detail, "go 1.27.3") {
		t.Errorf("detail = %q, want only the missing tool", detail)
	}
}

func TestEnvironmentStart_RunsAndStopsTheDatabases(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.answer("daemons.json", twoDaemons)
	stub.answer("tasks.json", bothTasks)
	manager := stub.manager()
	manager.Install(context.Background())
	stub.forgetCalls()

	_, stop, err := manager.Start(context.Background(), "bitmaster-sk/rurdesk")
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	assertCalls(t, stub.calls(), []string{
		": daemons ls --json", ": daemons start", ": tasks ls --json", ": run agent-setup", ": env --json", ": ls --current --json",
	})
	stub.forgetCalls()
	stop()

	assertCalls(t, stub.calls(), []string{": daemons stop", ": x pitchfork@" + pitchforkVersion + " -- pitchfork supervisor stop"})
	leftovers, err := filepath.Glob(filepath.Join(os.TempDir(), environmentTempPrefix+"*"))
	if err != nil || len(leftovers) > 0 {
		t.Errorf("temp directories left: %q (%v)", leftovers, err)
	}
}

func TestEnvironmentStart_WithoutDatabasesStartsNoDaemon(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	manager := stub.manager()
	manager.Install(context.Background())

	if _, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk"); err != nil {
		t.Fatalf("Start: %v", err)
	}

	for _, call := range stub.calls() {
		if strings.Contains(call, "daemons start") || strings.Contains(call, "daemons stop") || strings.Contains(call, "pitchfork") {
			t.Errorf("ran %q without a database", call)
		}
	}
}

func TestEnvironmentStart_PicksTheProfileOfTheRepo(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.declare("agent-environment.my-flask.toml", "")
	manager := stub.manager()
	manager.Install(context.Background())

	for repoPath, profile := range map[string]string{"pallets/My.Flask": "my-flask", "bitmaster-sk/rurdesk": "", "group/sub/my-flask": "my-flask"} {
		stub.forgetCalls()
		if _, err := startEnvironment(t, manager, repoPath); err != nil {
			t.Fatalf("Start(%s): %v", repoPath, err)
		}
		if calls := stub.calls(); calls[0] != profile+": daemons ls --json" {
			t.Errorf("%s used %q, want profile %q", repoPath, calls[0], profile)
		}
	}
}

func TestEnvironmentStart_WithoutProfileDoesNotWaitForTheInstall(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.flask.toml", "")
	manager := stub.manager()

	env, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk")

	if env != nil || err != nil {
		t.Errorf("Start = %v, %v, want no environment", env, err)
	}
	assertCalls(t, stub.calls(), nil)
}

func TestEnvironmentStart_WaitsForAnInstallThatHasNotBegun(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	manager := stub.manager()
	started := make(chan error, 1)
	go func() {
		_, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk")
		started <- err
	}()
	select {
	case err := <-started:
		t.Fatalf("Start returned before the install: %v", err)
	case <-time.After(100 * time.Millisecond):
	}

	manager.Install(context.Background())

	select {
	case err := <-started:
		if err != nil {
			t.Fatalf("Start: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Start did not continue after the install")
	}
}

func TestEnvironmentStart_CancelStopsOnlyTheWaiting(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "wait = install\n")
	manager := stub.manager()
	installed := make(chan struct{})
	go func() {
		manager.Install(context.Background())
		close(installed)
	}()
	stub.waitForCall(": install")
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	_, stop, err := manager.Start(ctx, "bitmaster-sk/rurdesk")
	stop()

	if !errors.Is(err, context.Canceled) {
		t.Errorf("err = %v, want context canceled", err)
	}
	stub.answer("release", "")
	<-installed
	if _, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk"); err != nil {
		t.Errorf("the install did not finish: %v", err)
	}
}

func TestEnvironmentStart_CancelledStageLetsTheRepeatedInstallFinish(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "fail = install\n")
	manager := stub.manager()
	manager.Install(context.Background())
	stub.declare("agent-environment.toml", "wait = install\n")
	stub.forgetCalls()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() {
		stub.waitForCall(": install")
		cancel()
	}()

	_, stop, err := manager.Start(ctx, "bitmaster-sk/rurdesk")
	stop()

	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context canceled", err)
	}
	stub.answer("release", "")
	if _, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk"); err != nil {
		t.Fatalf("Start after the cancel: %v", err)
	}
	if n := countCalls(stub.calls(), ": install"); n != 1 {
		t.Errorf("installed %d times, want the one the cancelled stage began", n)
	}
}

func TestEnvironmentStart_RetriesAFailedInstallOncePerStage(t *testing.T) {
	stub := newMiseStub(t)
	stub.answer("env.json", `{"PATH":"/bin","X_PASSWORD":"supersecret1"}`)
	stub.declare("agent-environment.toml", "fail = install\n")
	manager := stub.manager()
	manager.Install(context.Background())

	for range 2 {
		stub.forgetCalls()
		_, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk")

		detail := environmentErrorDetail(t, err)
		if !strings.Contains(detail, "mise install") || !strings.Contains(detail, "boom") {
			t.Errorf("detail = %q", detail)
		}
		if strings.Contains(detail, "supersecret1") {
			t.Errorf("detail shows the password: %q", detail)
		}
		if n := countCalls(stub.calls(), ": install"); n != 1 {
			t.Errorf("installed %d times, want 1", n)
		}
	}
}

func countCalls(calls []string, want string) int {
	count := 0
	for _, call := range calls {
		if call == want {
			count++
		}
	}
	return count
}

func TestEnvironmentStart_RepairedFileWorksWithoutARestart(t *testing.T) {
	for _, failing := range []string{"install", "daemons start", "run agent-setup", "ls --current"} {
		t.Run(failing, func(t *testing.T) {
			stub := newMiseStub(t)
			stub.declare("agent-environment.toml", "fail = "+failing+"\n")
			stub.declare("agent-environment.flask.toml", "")
			stub.answer("daemons.json", twoDaemons)
			stub.answer("tasks.json", bothTasks)
			manager := stub.manager()
			manager.Install(context.Background())
			_, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk")
			environmentErrorDetail(t, err)

			stub.declare("agent-environment.toml", "")
			stub.forgetCalls()
			if _, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk"); err != nil {
				t.Fatalf("Start after the repair: %v", err)
			}

			if countCalls(stub.calls(), "flask: install") != 1 {
				t.Errorf("the repaired common file was not installed for the other profile: %q", stub.calls())
			}
		})
	}
}

func TestEnvironmentStart_FailureOfOneProfileLeavesTheOthersReady(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.declare("agent-environment.flask.toml", "fail = install\n")
	manager := stub.manager()
	manager.Install(context.Background())
	stub.forgetCalls()

	if _, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk"); err != nil {
		t.Errorf("the common profile failed too: %v", err)
	}
	if countCalls(stub.calls(), ": install") != 0 {
		t.Error("a ready profile was installed again")
	}
	_, err := startEnvironment(t, manager, "pallets/flask")
	environmentErrorDetail(t, err)
}

func TestEnvironmentStart_StopsDatabasesAfterAFailedSetup(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "fail = run agent-setup\n")
	stub.answer("daemons.json", twoDaemons)
	stub.answer("tasks.json", bothTasks)
	manager := stub.manager()
	manager.Install(context.Background())

	_, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk")

	environmentErrorDetail(t, err)
	if countCalls(stub.calls(), ": daemons stop") != 1 {
		t.Errorf("databases were not stopped once: %q", stub.calls())
	}
}

func TestEnvironmentStart_CancelDuringSetupIsNoFailure(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "wait = daemons start\n")
	stub.answer("daemons.json", twoDaemons)
	manager := stub.manager()
	manager.Install(context.Background())
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() {
		stub.waitForCall(": daemons start")
		cancel()
	}()

	_, stop, err := manager.Start(ctx, "bitmaster-sk/rurdesk")
	stop()

	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context canceled", err)
	}
	if countCalls(stub.calls(), ": daemons stop") != 1 {
		t.Errorf("databases were not stopped: %q", stub.calls())
	}
	stub.answer("release", "")
	stub.forgetCalls()
	if _, err := startEnvironment(t, manager, "bitmaster-sk/rurdesk"); err != nil {
		t.Fatalf("Start after the cancel: %v", err)
	}
	if countCalls(stub.calls(), ": install") != 0 {
		t.Error("the cancelled stage made the gateway install again")
	}
}

func environmentOrchestrator(t *testing.T, stub *miseStub) (*Orchestrator, *recordingAgent, *trackerRecorder, Task) {
	t.Helper()
	recorder, trackerURL := newTrackerRecorder(t)
	orchestrator, agent, repo := modelTestOrchestrator(t, trackerURL, 0)
	orchestrator.environment = stub.manager()
	task := Task{RunToken: testRunToken, Repo: repo, IdTask: 1, IdRun: 2, IdUserAgent: 1, IdIssue: 3, Stage: StageImplementation}
	return orchestrator, agent, recorder, task
}

func TestRunStage_PreparesTheEnvironmentOnlyForTheImplementation(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.answer("daemons.json", twoDaemons)
	orchestrator, agent, _, task := environmentOrchestrator(t, stub)
	orchestrator.InstallEnvironment(context.Background())
	stub.forgetCalls()

	design := task
	design.Stage = StageDesign
	orchestrator.runStage(design)
	assertCalls(t, stub.calls(), nil)

	orchestrator.runStage(task)

	ran := agent.ran()
	if len(ran) != 2 || ran[0].Environment != nil || ran[1].Environment == nil {
		t.Fatalf("agent runs = %d, want no environment for the design and one for the implementation", len(ran))
	}
	if countCalls(stub.calls(), ": daemons start") != 1 || countCalls(stub.calls(), ": daemons stop") != 1 {
		t.Errorf("databases were not started and stopped: %q", stub.calls())
	}
}

func TestRunStage_TellsThePlanningStagesWhatTheImplementationGets(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.answer("daemons.json", twoDaemons)
	stub.answer("tools.json", `{"go":[{"version":"1.27.3","installed":true}]}`)
	orchestrator, agent, _, task := environmentOrchestrator(t, stub)
	orchestrator.InstallEnvironment(context.Background())

	stages := []string{StageBrainstorming, StageDesign, StageImplementationPlan}
	for _, stage := range stages {
		task.Stage = stage
		orchestrator.runStage(task)
	}

	ran := agent.ran()
	if len(ran) != len(stages) {
		t.Fatalf("agent runs = %d, want %d", len(ran), len(stages))
	}
	for _, got := range ran {
		if got.Environment != nil {
			t.Errorf("%s got the tools themselves", got.Stage)
		}
		if got.PlannedEnvironment == nil {
			t.Errorf("%s does not know the environment of the implementation", got.Stage)
			continue
		}
		assertCalls(t, got.PlannedEnvironment.Tools, []string{"go 1.27.3"})
		assertCalls(t, got.PlannedEnvironment.Services, []string{"postgres 127.0.0.1:5432", "redis 127.0.0.1:6379"})
	}
}

func TestEnvironmentPlanned_DoesNotWaitForTheInstall(t *testing.T) {
	stub := newMiseStub(t)
	if planned := stub.manager().Planned("bitmaster-sk/rurdesk"); planned != nil {
		t.Errorf("Planned without a declaration = %+v, want nil", planned)
	}

	stub.declare("agent-environment.toml", "")

	planned := stub.manager().Planned("bitmaster-sk/rurdesk")
	if planned == nil || len(planned.Tools) != 0 || len(planned.Services) != 0 {
		t.Errorf("Planned before the install = %+v, want an environment without details", planned)
	}
}

func TestRunStage_FailedEnvironmentFailsTheStageWithoutTheAgent(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "fail = install\n")
	orchestrator, agent, recorder, task := environmentOrchestrator(t, stub)
	orchestrator.InstallEnvironment(context.Background())

	orchestrator.runStage(task)

	if len(agent.ran()) != 0 {
		t.Error("the agent ran without its environment")
	}
	payload, ok := recorder.complete("/agent/task/1/complete")
	if !ok || payload.Outcome != OutcomeErrored || payload.ErrorReason != "environment_failed" {
		t.Errorf("complete = %+v (%v)", payload, ok)
	}
}

func TestRunStage_CancelWhileWaitingForTheInstallReportsNothing(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	orchestrator, agent, recorder, task := environmentOrchestrator(t, stub)
	done := startStage(orchestrator, task)
	waitUntil(t, "the stage holds the slot", func() bool { return orchestrator.hasStageSlot(task.IdTask) })

	if err := orchestrator.HandleEvent(cancelledEvent(task.IdRun, `{}`)); err != nil {
		t.Fatal(err)
	}
	waitDone(t, done, "the cancelled stage")

	if len(agent.ran()) != 0 {
		t.Error("the agent ran after the cancel")
	}
	if payload, ok := recorder.complete("/agent/task/1/complete"); ok {
		t.Errorf("a cancelled stage reported %+v", payload)
	}
}

func TestRunStage_StopsTheDatabasesWhenTheAgentFails(t *testing.T) {
	stub := newMiseStub(t)
	stub.declare("agent-environment.toml", "")
	stub.answer("daemons.json", twoDaemons)
	orchestrator, _, _, task := environmentOrchestrator(t, stub)
	orchestrator.agent = &failingAgent{detail: "agent crashed"}
	orchestrator.InstallEnvironment(context.Background())

	orchestrator.runStage(task)

	if countCalls(stub.calls(), ": daemons stop") != 1 {
		t.Errorf("databases kept running: %q", stub.calls())
	}
}

func TestAgentEnv_AddsThePreparedEnvironment(t *testing.T) {
	base := []string{"PATH=/usr/bin", "HOME=/root", "GIT_PAGER=cat"}
	environment := &AgentEnvironment{Path: "/tools/bin:/usr/bin", Vars: []string{"HOME=/elsewhere", "TEST_DATABASE_HOST=127.0.0.1"}}

	env := AgentEnv(base, "", "", environment)

	assertCalls(t, env, []string{
		"HOME=/root", "GIT_PAGER=cat",
		"PATH=/tools/bin:/usr/bin", "RURDESK_TOOL_PATH=/tools/bin:/usr/bin", "TEST_DATABASE_HOST=127.0.0.1",
	})
}

func TestEnvironmentCommand_CanReopenItsOutputByPath(t *testing.T) {
	if os.Geteuid() != 0 {
		t.Skip("switching the user needs root")
	}
	stub := newMiseStub(t)
	manager := stub.manager()
	manager.toolUser = &syscall.Credential{Uid: 1234, Gid: 1234}
	manager.configDir = "/" // t.TempDir is closed to other users
	session, err := manager.newSession(commonProfile)
	if err != nil {
		t.Fatal(err)
	}
	defer session.close()

	output, err := session.runAsToolUser(context.Background(), "sh", "-c", "echo progress > /dev/stderr && echo result > /dev/stdout")

	if err != nil || string(output) != "result\n" {
		t.Errorf("output = %q, err = %v", output, err)
	}
}
