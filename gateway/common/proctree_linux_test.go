//go:build linux

package common

import (
	"bufio"
	"context"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestProcTreeStageEnvProcessesFindsOrphansOfTheStage(t *testing.T) {
	stage := t.TempDir()
	inStage := startOrphan(t, stage)
	inSubdir := startOrphan(t, filepath.Join(stage, "sub"))
	otherStage := startOrphan(t, t.TempDir())
	samePrefix := startOrphan(t, stage+"4")

	found := pidSet(stageEnvProcesses(stage))

	for _, pid := range []int{inStage, inSubdir} {
		if !found[pid] {
			t.Errorf("stage process %d not found", pid)
		}
	}
	for _, pid := range []int{otherStage, samePrefix} {
		if found[pid] {
			t.Errorf("process %d of another TMPDIR found", pid)
		}
	}
	if found[os.Getpid()] {
		t.Error("the gateway itself was found")
	}
}

func TestProcTreeStageEnvProcessesFindsNothingWithoutStageDir(t *testing.T) {
	startOrphan(t, t.TempDir())
	if found := stageEnvProcesses(""); len(found) != 0 {
		t.Errorf("found %d processes for an empty stage dir", len(found))
	}
}

func TestProcTreeDescendantsOfFindsGrandchildWithoutEnv(t *testing.T) {
	cmd := exec.Command("sh", "-c", `sh -c 'env -i sleep 300 >/dev/null 2>&1 & echo $!; wait'; true`)
	pids := startWithPids(t, cmd, 1)

	found := pidSet(descendantsOf(cmd.Process.Pid))

	if !found[pids[0]] {
		t.Errorf("grandchild %d not among descendants %v", pids[0], found)
	}
	if found[cmd.Process.Pid] {
		t.Error("the agent itself is among its descendants")
	}
}

func TestProcTreeParsesCommandNameWithParenthesisAndSpace(t *testing.T) {
	// A script, because its name becomes the command name whatever the system binaries are.
	odd := filepath.Join(t.TempDir(), "a) b")
	if err := os.WriteFile(odd, []byte("#!/bin/sh\necho $$\nread -r line\n"), 0o755); err != nil {
		t.Fatalf("writing %q: %v", odd, err)
	}
	stage := t.TempDir()
	cmd := exec.Command(odd)
	cmd.Env = append(os.Environ(), "TMPDIR="+stage)
	if _, err := cmd.StdinPipe(); err != nil {
		t.Fatalf("stdin pipe: %v", err)
	}
	startWithPids(t, cmd, 1)
	comm, err := os.ReadFile("/proc/" + strconv.Itoa(cmd.Process.Pid) + "/comm")
	if err != nil || strings.TrimSpace(string(comm)) != "a) b" {
		t.Fatalf("command name %q: %v", comm, err)
	}

	var got *processInfo
	for _, info := range stageEnvProcesses(stage) {
		if info.pid == cmd.Process.Pid {
			got = &info
		}
	}
	if got == nil {
		t.Fatalf("process %d not found", cmd.Process.Pid)
	}
	if got.ppid != os.Getpid() || got.pgid != syscall.Getpgrp() || got.startTime == 0 {
		t.Errorf("parsed %+v, want ppid %d, pgid %d and a start time", *got, os.Getpid(), syscall.Getpgrp())
	}
}

func TestProcTreeStopGracefullyKillsStageProcessesOnCancel(t *testing.T) {
	stage := t.TempDir()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	cmd := exec.CommandContext(ctx, "sh", "-c", `trap 'exit 0' TERM
setsid sleep 300 >/dev/null 2>&1 &
echo $!
env -i sleep 300 >/dev/null 2>&1 &
echo $!
while :; do sleep 0.05; done`)
	killLeftovers := StopGracefully(cmd, 2*time.Second, stage)
	cmd.Env = append(os.Environ(), "TMPDIR="+stage)
	pids := startWithPids(t, cmd, 2)

	cancel()
	_ = cmd.Wait()
	killLeftovers()

	for _, pid := range pids {
		waitUntilDead(t, pid)
	}
}

func TestProcTreeKillLeftoversKillsNothingWithoutCancel(t *testing.T) {
	stage := t.TempDir()
	cmd := exec.CommandContext(context.Background(), "sh", "-c", `setsid sleep 300 >/dev/null 2>&1 &
echo $!`)
	killLeftovers := StopGracefully(cmd, time.Second, stage)
	cmd.Env = append(os.Environ(), "TMPDIR="+stage)
	pids := startWithPids(t, cmd, 1)

	if err := cmd.Wait(); err != nil {
		t.Fatalf("agent failed: %v", err)
	}
	killLeftovers()

	time.Sleep(100 * time.Millisecond)
	if !processAlive(pids[0]) {
		t.Errorf("process %d was killed without a cancel", pids[0])
	}
}

func TestProcTreeStopGracefullyKillsChildHoldingStdoutWithoutWait(t *testing.T) {
	const grace = 2 * time.Second
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	cmd := exec.CommandContext(ctx, "sh", "-c", `trap 'exit 0' TERM
sleep 300 &
echo $!
while :; do sleep 0.05; done`)
	killLeftovers := StopGracefully(cmd, grace, t.TempDir())
	t.Cleanup(killLeftovers)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout pipe: %v", err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatalf("starting agent: %v", err)
	}
	t.Cleanup(func() { _ = cmd.Process.Kill() })
	reader := bufio.NewReader(stdout)
	holder := readPid(t, reader)
	t.Cleanup(func() { _ = syscall.Kill(holder, syscall.SIGKILL) })

	cancel()
	eof := make(chan struct{})
	go func() {
		_, _ = io.Copy(io.Discard, reader)
		close(eof)
	}()
	select {
	case <-eof:
	case <-time.After(grace + 3*time.Second):
		t.Fatal("stdout still open: the child holding it was not killed")
	}
	_ = cmd.Wait()
	waitUntilDead(t, holder)
}

// startOrphan starts a sleep with the given TMPDIR whose parent shell exits at once.
func startOrphan(t *testing.T, tmpDir string) int {
	t.Helper()
	cmd := exec.Command("sh", "-c", `setsid sleep 300 >/dev/null 2>&1 & echo $!`)
	cmd.Env = append(os.Environ(), "TMPDIR="+tmpDir)
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("starting orphan: %v", err)
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(out)))
	if err != nil {
		t.Fatalf("orphan pid %q: %v", out, err)
	}
	t.Cleanup(func() { _ = syscall.Kill(pid, syscall.SIGKILL) })
	return pid
}

// startWithPids starts cmd and reads the first count lines of its stdout as pids.
func startWithPids(t *testing.T, cmd *exec.Cmd, count int) []int {
	t.Helper()
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout pipe: %v", err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatalf("starting agent: %v", err)
	}
	t.Cleanup(func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	})
	reader := bufio.NewReader(stdout)
	pids := make([]int, 0, count)
	for range count {
		pid := readPid(t, reader)
		t.Cleanup(func() { _ = syscall.Kill(pid, syscall.SIGKILL) })
		pids = append(pids, pid)
	}
	return pids
}

func readPid(t *testing.T, reader *bufio.Reader) int {
	t.Helper()
	line, err := reader.ReadString('\n')
	if err != nil {
		t.Fatalf("reading pid: %v", err)
	}
	pid, err := strconv.Atoi(strings.TrimSpace(line))
	if err != nil {
		t.Fatalf("pid %q: %v", line, err)
	}
	return pid
}

func pidSet(processes []processInfo) map[int]bool {
	set := make(map[int]bool, len(processes))
	for _, process := range processes {
		set[process.pid] = true
	}
	return set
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

func waitUntilDead(t *testing.T, pid int) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if !processAlive(pid) {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Errorf("process %d still alive", pid)
}
