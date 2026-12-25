package common

import (
	"bytes"
	"errors"
	"os"
	"strconv"
	"strings"
	"syscall"

	"github.com/rs/zerolog/log"
)

type processInfo struct {
	pid, ppid, pgid int
	startTime       uint64
}

// descendantsOf returns every process below agentPid in the parent tree.
func descendantsOf(agentPid int) []processInfo {
	children := make(map[int][]processInfo)
	for _, info := range allProcesses() {
		children[info.ppid] = append(children[info.ppid], info)
	}
	var descendants []processInfo
	queue := []int{agentPid}
	for len(queue) > 0 {
		parent := queue[0]
		queue = queue[1:]
		for _, child := range children[parent] {
			descendants = append(descendants, child)
			queue = append(queue, child.pid)
		}
	}
	return descendants
}

// stageEnvProcesses returns every process except the gateway whose TMPDIR is stageTempDir or lies below it.
func stageEnvProcesses(stageTempDir string) []processInfo {
	if stageTempDir == "" {
		return nil
	}
	self := os.Getpid()
	var found []processInfo
	for _, info := range allProcesses() {
		if info.pid == self {
			continue
		}
		tmpDir, ok := environTmpDir(info.pid)
		if ok && (tmpDir == stageTempDir || strings.HasPrefix(tmpDir, stageTempDir+"/")) {
			found = append(found, info)
		}
	}
	return found
}

// killStageProcesses SIGKILLs the stage processes and the snapshot processes that still run, with their process groups.
func killStageProcesses(stageTempDir string, snapshot []processInfo) {
	targets := stageEnvProcesses(stageTempDir)
	for _, info := range snapshot {
		current, _, ok := readProcessStat(info.pid)
		if ok && current.startTime == info.startTime {
			targets = append(targets, current)
		}
	}
	ownGroup := syscall.Getpgrp()
	for _, info := range targets {
		killProcess(info.pid, info.pid)
		if info.pgid != ownGroup && info.pgid > 0 {
			killProcess(-info.pgid, info.pid)
		}
	}
}

func killProcess(target, pid int) {
	if err := syscall.Kill(target, syscall.SIGKILL); err != nil && !errors.Is(err, syscall.ESRCH) {
		log.Warn().Int("pid", pid).Int("target", target).Err(err).Msg("killing agent leftover failed")
	}
}

// processExited reports whether pid is gone or a zombie.
func processExited(pid int) bool {
	_, state, ok := readProcessStat(pid)
	return !ok || state == 'Z'
}

func allProcesses() []processInfo {
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return nil
	}
	processes := make([]processInfo, 0, len(entries))
	for _, entry := range entries {
		pid, err := strconv.Atoi(entry.Name())
		if err != nil {
			continue
		}
		if info, _, ok := readProcessStat(pid); ok {
			processes = append(processes, info)
		}
	}
	return processes
}

// readProcessStat parses /proc/<pid>/stat after the last ')', since the command name may contain ')' and spaces.
func readProcessStat(pid int) (info processInfo, state byte, ok bool) {
	raw, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/stat")
	if err != nil {
		return processInfo{}, 0, false
	}
	end := bytes.LastIndexByte(raw, ')')
	if end < 0 {
		return processInfo{}, 0, false
	}
	// Fields from 3 (state) on: ppid is field 4, pgrp field 5, starttime field 22.
	fields := strings.Fields(string(raw[end+1:]))
	if len(fields) < 20 || len(fields[0]) == 0 {
		return processInfo{}, 0, false
	}
	ppid, errPpid := strconv.Atoi(fields[1])
	pgid, errPgid := strconv.Atoi(fields[2])
	startTime, errStart := strconv.ParseUint(fields[19], 10, 64)
	if errPpid != nil || errPgid != nil || errStart != nil {
		return processInfo{}, 0, false
	}
	return processInfo{pid: pid, ppid: ppid, pgid: pgid, startTime: startTime}, fields[0][0], true
}

func environTmpDir(pid int) (string, bool) {
	raw, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/environ")
	if err != nil {
		return "", false
	}
	for _, entry := range bytes.Split(raw, []byte{0}) {
		if value, found := bytes.CutPrefix(entry, []byte("TMPDIR=")); found {
			return string(value), true
		}
	}
	return "", false
}
