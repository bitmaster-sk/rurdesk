package common

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

const environmentErrorTailBytes = 2048

func (s *environmentSession) mise(ctx context.Context, args ...string) ([]byte, error) {
	return s.runAsToolUser(ctx, s.manager.miseBinary, args...)
}

func (s *environmentSession) runAsToolUser(ctx context.Context, name string, args ...string) ([]byte, error) {
	env := append(s.baseEnv(),
		"HOME="+s.manager.homeDir,
		"MISE_DATA_DIR="+filepath.Join(s.manager.toolsDir, "data"),
		"MISE_CACHE_DIR="+filepath.Join(s.manager.toolsDir, "cache"),
		"MISE_STATE_DIR="+filepath.Join(s.tempDir, "state"),
		"XDG_STATE_HOME="+filepath.Join(s.tempDir, "xdg-state"),
	)
	return s.run(ctx, s.manager.toolUser, env, name, args...)
}

// runAsRoot keeps mise files of its own, so the tool user never meets one that belongs to root.
func (s *environmentSession) runAsRoot(ctx context.Context, name string, args ...string) ([]byte, error) {
	home := filepath.Join(s.tempDir, "root")
	env := append(s.baseEnv(),
		"HOME="+home,
		"MISE_DATA_DIR="+filepath.Join(home, "data"),
		"MISE_CACHE_DIR="+filepath.Join(home, "cache"),
		"MISE_STATE_DIR="+filepath.Join(home, "state"),
		"XDG_STATE_HOME="+filepath.Join(home, "xdg-state"),
	)
	return s.run(ctx, nil, env, name, args...)
}

func (s *environmentSession) baseEnv() []string {
	var env []string
	for _, name := range toolEnvPassthrough {
		if value, isSet := os.LookupEnv(name); isSet {
			env = append(env, name+"="+value)
		}
	}
	return append(env,
		"TMPDIR="+s.tempDir,
		"MISE_YES=1",
		"MISE_EXPERIMENTAL=1",
		"MISE_ENV="+s.profile,
		"MISE_TRUSTED_CONFIG_PATHS="+s.manager.configDir,
	)
}

func (s *environmentSession) run(ctx context.Context, credential *syscall.Credential, env []string, name string, args ...string) ([]byte, error) {
	step := strings.Join(append([]string{filepath.Base(name)}, args...), " ") +
		" (" + profileFileName(environmentFilePrefix, s.profile) + ")"
	outputDir, err := os.MkdirTemp("", environmentTempPrefix+"output-")
	if err != nil {
		return nil, environmentError(step, err.Error())
	}
	defer func() { _ = os.RemoveAll(outputDir) }()

	cmd := exec.Command(name, args...)
	cmd.Dir = s.manager.configDir
	cmd.Env = env
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Credential: credential}
	stdout, stderr, err := runWithOutputFiles(ctx, cmd, outputDir)
	if err != nil {
		output := s.manager.secrets.Redact(string(stdout) + string(stderr))
		return nil, environmentError(step, fmt.Sprintf("%v\n%s", err, tail(output, environmentErrorTailBytes)))
	}
	return stdout, nil
}

// runWithOutputFiles collects the output in files, not pipes: a database keeps the pipe of the
// command that started it open, and Wait would not return.
func runWithOutputFiles(ctx context.Context, cmd *exec.Cmd, dir string) (stdout, stderr []byte, err error) {
	files := make([]*os.File, 0, 2)
	for _, name := range []string{"stdout", "stderr"} {
		file, err := os.Create(filepath.Join(dir, name))
		if err != nil {
			return nil, nil, err
		}
		defer func() { _ = file.Close() }()
		// A command that opens /dev/stderr by path needs to own the file behind it.
		if credential := cmd.SysProcAttr.Credential; credential != nil {
			if err := file.Chown(int(credential.Uid), int(credential.Gid)); err != nil {
				return nil, nil, err
			}
		}
		files = append(files, file)
	}
	cmd.Stdout, cmd.Stderr = files[0], files[1]
	runErr := runProcessGroup(ctx, cmd)
	if stdout, err = os.ReadFile(files[0].Name()); err != nil {
		return nil, nil, errors.Join(runErr, err)
	}
	if stderr, err = os.ReadFile(files[1].Name()); err != nil {
		return nil, nil, errors.Join(runErr, err)
	}
	return stdout, stderr, runErr
}

// runProcessGroup needs cmd to lead its own process group, which it stops as a whole when ctx ends.
func runProcessGroup(ctx context.Context, cmd *exec.Cmd) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		stopProcessGroup(cmd.Process.Pid)
		return errors.Join(ctx.Err(), <-done)
	}
}

func stopProcessGroup(pgid int) {
	_ = syscall.Kill(-pgid, syscall.SIGTERM)
	deadline := time.Now().Add(ProcessKillGrace)
	for time.Now().Before(deadline) {
		if err := syscall.Kill(-pgid, 0); errors.Is(err, syscall.ESRCH) {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	_ = syscall.Kill(-pgid, syscall.SIGKILL)
}

func tail(text string, maxBytes int) string {
	text = strings.TrimSpace(text)
	if len(text) > maxBytes {
		text = text[len(text)-maxBytes:]
	}
	return strings.ToValidUTF8(text, "")
}

// returnOwnership gives everything below root to uid and gid without following symlinks.
func returnOwnership(ctx context.Context, root string, uid, gid uint32) error {
	return filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if errors.Is(err, fs.ErrNotExist) && path != root {
			return nil
		}
		if err != nil {
			return err
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if stat, ok := info.Sys().(*syscall.Stat_t); ok && stat.Uid == uid && stat.Gid == gid {
			return nil
		}
		return os.Lchown(path, int(uid), int(gid))
	})
}
