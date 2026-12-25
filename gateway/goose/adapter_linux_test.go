//go:build linux

package goose

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/gateway/common"
)

func TestCancelKillsProcessesTheAgentStarted(t *testing.T) {
	dir := t.TempDir()
	startedFile := filepath.Join(dir, "started")
	stub := filepath.Join(dir, "goose-stub.sh")
	// The subshell exits at once, so the sleep is orphaned before the cancel.
	script := "#!/bin/sh\n(setsid sleep 300 >/dev/null 2>&1 & echo $! > " + startedFile + ".tmp)\n" +
		"echo \"$TMPDIR\" >> " + startedFile + ".tmp\nmv " + startedFile + ".tmp " + startedFile + "\nexec sleep 30\n"
	if err := os.WriteFile(stub, []byte(script), 0o755); err != nil {
		t.Fatalf("writing stub: %v", err)
	}
	t.Setenv("GOOSE_BINARY", stub)
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	cfg := &common.Config{
		TrackerMCPUrl: "http://issue.proxy/mcp/sse",
		AgentApiKey:   "deadbeef",
		Goose:         &common.GooseConfig{},
	}
	adapter := NewGooseAdapter(cfg, common.NewTrackerClient(cfg))

	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	task := common.Task{IdRun: 8, IdTask: 1, Stage: common.StageImplementation, WorktreePath: t.TempDir()}
	result := make(chan error, 1)
	go func() {
		_, err := adapter.Run(ctx, task)
		result <- err
	}()
	waitForFile(t, startedFile)
	started, err := os.ReadFile(startedFile)
	if err != nil {
		t.Fatalf("reading started file: %v", err)
	}
	lines := strings.Split(strings.TrimSpace(string(started)), "\n")
	sleepPid, err := strconv.Atoi(lines[0])
	if err != nil || len(lines) != 2 {
		t.Fatalf("started file %q: %v", started, err)
	}
	t.Cleanup(func() { _ = syscall.Kill(sleepPid, syscall.SIGKILL) })

	cancel()
	select {
	case err := <-result:
		if err == nil || !strings.Contains(err.Error(), "goose cancelled") {
			t.Fatalf("Run returned %v, want goose cancelled", err)
		}
	case <-time.After(common.ProcessKillGrace + 5*time.Second):
		t.Fatal("Run did not return after cancel")
	}

	if _, err := os.Stat(lines[1]); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("stage TMPDIR %q still exists: %v", lines[1], err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for processAlive(sleepPid) {
		if time.Now().After(deadline) {
			t.Fatalf("process %d started by the agent is still alive", sleepPid)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// processAlive reports whether pid exists and is not a zombie.
func processAlive(pid int) bool {
	stat, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/stat")
	if err != nil {
		return false
	}
	rest := string(stat[strings.LastIndexByte(string(stat), ')')+1:])
	return !strings.HasPrefix(strings.TrimSpace(rest), "Z")
}
