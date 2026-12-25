//go:build !linux

package common

type processInfo struct{}

func descendantsOf(int) []processInfo { return nil }

func killStageProcesses(string, []processInfo) {}

func processExited(int) bool { return true }
