package common

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/user"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/rs/zerolog/log"
)

const (
	environmentFilePrefix = "agent-environment"
	environmentTempPrefix = "rurdesk-environment-"

	// pitchforkVersion is the supervisor mise runs the databases with. mise itself would download the latest one.
	pitchforkVersion = "2.41.0"

	// toolUserName owns the tools and runs the databases: Postgres refuses to run as root.
	toolUserName = "node"

	installTaskName = "agent-install"
	setupTaskName   = "agent-setup"

	profileInstallTimeout   = 20 * time.Minute
	environmentStartTimeout = 5 * time.Minute
	environmentStopTimeout  = 30 * time.Second
	killLeftoversTimeout    = 5 * time.Second
)

// commonProfile is the profile of agent-environment.toml, used by every repo without its own file.
const commonProfile = ""

var profileFilePattern = regexp.MustCompile(`^` + environmentFilePrefix + `(?:\.([a-z0-9_-]+))?\.toml$`)

// localProfile is not allowed: mise loads mise.local.toml into every profile.
const localProfile = "local"

var notInProfileName = regexp.MustCompile(`[^a-z0-9_-]`)

// toolEnvPassthrough is all mise gets from the gateway env, so no secret reaches what it installs.
var toolEnvPassthrough = []string{
	"PATH", "LANG",
	"HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy",
	"SSL_CERT_FILE", "SSL_CERT_DIR",
}

// reservedVarPrefixes are variables a declaration must not set for the agent.
var reservedVarPrefixes = []string{
	"MISE_", "RURDESK_", "GATEWAY_", "TRACKER_",
	"ANTHROPIC_", "CLAUDE_", "GOOSE_", "GOOGLE_", "OPENAI_", "OLLAMA_",
}

// AgentEnvironment is what the agent of one stage gets.
type AgentEnvironment struct {
	Path     string   // whole PATH of the agent
	Vars     []string // KEY=value
	Tools    []string // "go 1.27.3"
	Services []string // "postgres 127.0.0.1:5432"
}

func (e *AgentEnvironment) VarNames() []string {
	names := make([]string, 0, len(e.Vars))
	for _, entry := range e.Vars {
		name, _, _ := strings.Cut(entry, "=")
		names = append(names, name)
	}
	return names
}

// EnvironmentManager installs the tools the operator declared and runs the databases of a stage.
type EnvironmentManager struct {
	stateDir     string
	toolsDir     string
	configDir    string
	homeDir      string // some tools, such as Rust, are installed below HOME
	miseBinary   string
	redactSecret func(string)
	secrets      *SecretSet
	isRoot       bool
	toolUser     *syscall.Credential
	toolUserErr  error

	// lock keeps an install and a running environment apart: stopping one kills every process of the tool user.
	lock chan struct{}
	// installed closes after the first Install, which also sets gatewayCtx.
	installed     chan struct{}
	installedOnce sync.Once
	gatewayCtx    context.Context

	mu sync.Mutex
	// profiles maps each declared profile to the error of its last preparation.
	profiles map[string]error
	// planned holds the tools and databases of every installed profile.
	planned map[string]AgentEnvironment
}

func NewEnvironmentManager(cfg *Config, redactSecret func(string)) *EnvironmentManager {
	m := &EnvironmentManager{
		stateDir:     cfg.StateDir,
		toolsDir:     cfg.ToolsDir,
		configDir:    filepath.Join(cfg.ToolsDir, "config"),
		homeDir:      filepath.Join(cfg.ToolsDir, "home"),
		miseBinary:   envOrDefault("MISE_BINARY", "mise"),
		redactSecret: redactSecret,
		secrets:      NewSecretSet(),
		isRoot:       os.Geteuid() == 0,
		lock:         make(chan struct{}, 1),
		installed:    make(chan struct{}),
		gatewayCtx:   context.Background(),
		profiles:     map[string]error{},
	}
	if m.isRoot {
		m.toolUser, m.toolUserErr = lookupToolUser()
	}
	declared, _ := m.declaredProfiles()
	for _, profile := range declared {
		m.profiles[profile] = nil
	}
	return m
}

func lookupToolUser() (*syscall.Credential, error) {
	account, err := user.Lookup(toolUserName)
	if err != nil {
		return nil, err
	}
	uid, err := strconv.ParseUint(account.Uid, 10, 32)
	if err != nil {
		return nil, fmt.Errorf("uid of %s: %w", toolUserName, err)
	}
	gid, err := strconv.ParseUint(account.Gid, 10, 32)
	if err != nil {
		return nil, fmt.Errorf("gid of %s: %w", toolUserName, err)
	}
	return &syscall.Credential{Uid: uint32(uid), Gid: uint32(gid)}, nil
}

// Install prepares every declared profile once at gateway start. Without a declaration it does nothing.
func (m *EnvironmentManager) Install(ctx context.Context) {
	defer m.installedOnce.Do(func() { close(m.installed) })
	if err := m.acquire(ctx); err != nil {
		return
	}
	defer m.release()
	m.gatewayCtx = ctx
	m.installProfiles(ctx)
}

// Start prepares the environment of one stage and returns nil when none is declared for the repo.
// The caller must call stop, which is never nil.
func (m *EnvironmentManager) Start(ctx context.Context, repoPath string) (env *AgentEnvironment, stop func(), err error) {
	nothingToStop := func() {}
	if _, isDeclared, _ := m.profileOf(repoPath); !isDeclared {
		return nil, nothingToStop, nil
	}
	select {
	case <-m.installed:
	case <-ctx.Done():
		return nil, nothingToStop, ctx.Err()
	}
	if err := m.acquire(ctx); err != nil {
		return nil, nothingToStop, err
	}

	profile, isDeclared, failure := m.profileOf(repoPath)
	if isDeclared && failure != nil {
		if err := m.reinstall(ctx); err != nil {
			return nil, nothingToStop, err
		}
		profile, isDeclared, failure = m.profileOf(repoPath)
	}
	if !isDeclared || failure != nil {
		m.release()
		return nil, nothingToStop, failure
	}

	session, err := m.newSession(profile)
	if err != nil {
		m.setProfile(profile, err)
		m.release()
		return nil, nothingToStop, err
	}
	stop = sync.OnceFunc(func() {
		session.close()
		m.release()
	})
	env, err = session.start(ctx)
	if err == nil {
		return env, stop, nil
	}
	stop()
	if ctx.Err() != nil {
		return nil, nothingToStop, ctx.Err()
	}
	m.setProfile(profile, err)
	return nil, nothingToStop, err
}

// Planned tells what an implementation in the repo gets, without waiting for the install. It is nil
// when nothing is declared, and has no details until the profile is installed.
func (m *EnvironmentManager) Planned(repoPath string) *AgentEnvironment {
	profile, isDeclared, _ := m.profileOf(repoPath)
	if !isDeclared {
		return nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	planned := m.planned[profile]
	return &planned
}

// reinstall repeats the install with the declarations as they are now. A cancelled stage stops
// waiting, but the install runs on and only then gives the lock back: a killed dpkg blocks the next one.
func (m *EnvironmentManager) reinstall(ctx context.Context) error {
	done := make(chan struct{})
	go func() {
		defer close(done)
		m.installProfiles(m.gatewayCtx)
	}()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		go func() {
			<-done
			m.release()
		}()
		return ctx.Err()
	}
}

func (m *EnvironmentManager) acquire(ctx context.Context) error {
	select {
	case m.lock <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (m *EnvironmentManager) release() { <-m.lock }

// profileOf picks the repo's own profile, else the common one.
func (m *EnvironmentManager) profileOf(repoPath string) (profile string, isDeclared bool, failure error) {
	name := repoPath[strings.LastIndex(repoPath, "/")+1:]
	name = notInProfileName.ReplaceAllString(strings.ToLower(name), "-")
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, candidate := range []string{name, commonProfile} {
		if failure, isDeclared := m.profiles[candidate]; isDeclared {
			return candidate, true, failure
		}
	}
	return "", false, nil
}

func (m *EnvironmentManager) setProfile(profile string, failure error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.profiles[profile] = failure
}

// declaredProfiles lists the profiles with a file in the state directory, the common one first.
func (m *EnvironmentManager) declaredProfiles() (profiles, ignoredFiles []string) {
	if m.stateDir == "" {
		return nil, nil
	}
	entries, err := os.ReadDir(m.stateDir)
	if err != nil {
		return nil, nil
	}
	for _, entry := range entries {
		name := entry.Name()
		if !strings.HasPrefix(name, environmentFilePrefix+".") || !strings.HasSuffix(name, ".toml") {
			continue
		}
		match := profileFilePattern.FindStringSubmatch(name)
		if match == nil || match[1] == localProfile {
			ignoredFiles = append(ignoredFiles, name)
			continue
		}
		profiles = append(profiles, match[1])
	}
	slices.Sort(profiles)
	return profiles, ignoredFiles
}

func profileFileName(prefix, profile string) string {
	if profile == commonProfile {
		return prefix + ".toml"
	}
	return prefix + "." + profile + ".toml"
}

// installProfiles must run with the lock held.
func (m *EnvironmentManager) installProfiles(ctx context.Context) {
	declared, ignored := m.declaredProfiles()
	if len(ignored) > 0 {
		log.Warn().Strs("files", ignored).Msg("these agent environment files are ignored: the repo name must be lower case, of a-z 0-9 _ - and not \"local\"")
	}
	copyFailures := m.copyDeclarations(declared)
	results := make(map[string]error, len(declared))
	planned := make(map[string]AgentEnvironment, len(declared))
	for _, profile := range declared {
		file := profileFileName(environmentFilePrefix, profile)
		start := time.Now()
		log.Info().Str("file", file).Msg("installing the agent environment")
		failure := cmp.Or(copyFailures[commonProfile], copyFailures[profile])
		if failure == nil {
			planned[profile], failure = m.installProfile(ctx, profile)
		}
		if failure != nil {
			log.Error().Str("file", file).Err(failure).Msg("installing the agent environment failed; the next implementation stage tries again")
		} else {
			log.Info().Str("file", file).Dur("duration", time.Since(start)).Msg("agent environment installed")
		}
		results[profile] = failure
	}
	m.mu.Lock()
	m.profiles = results
	m.planned = planned
	m.mu.Unlock()
}

// copyDeclarations puts the files under the names mise looks for, into a directory of their own.
func (m *EnvironmentManager) copyDeclarations(profiles []string) map[string]error {
	if len(profiles) == 0 {
		return nil
	}
	failures := map[string]error{}
	if err := os.RemoveAll(m.configDir); err != nil {
		failures[commonProfile] = environmentError("preparing "+m.configDir, err.Error())
		return failures
	}
	for _, dir := range []string{m.configDir, m.homeDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			failures[commonProfile] = environmentError("preparing "+dir, err.Error())
			return failures
		}
	}
	for _, profile := range profiles {
		source := filepath.Join(m.stateDir, profileFileName(environmentFilePrefix, profile))
		content, err := os.ReadFile(source)
		if err == nil {
			err = os.WriteFile(filepath.Join(m.configDir, profileFileName("mise", profile)), content, 0o644)
		}
		if err != nil {
			failures[profile] = environmentError("reading "+source, err.Error())
		}
	}
	return failures
}

func (m *EnvironmentManager) installProfile(ctx context.Context, profile string) (AgentEnvironment, error) {
	ctx, cancel := context.WithTimeout(ctx, profileInstallTimeout)
	defer cancel()
	// The agent runs as root and may have left files the tool user cannot replace.
	if m.toolUser != nil {
		if err := returnOwnership(ctx, m.toolsDir, m.toolUser.Uid, m.toolUser.Gid); err != nil {
			return AgentEnvironment{}, environmentError("returning the owner of "+m.toolsDir, err.Error())
		}
	}
	session, err := m.newSession(profile)
	if err != nil {
		return AgentEnvironment{}, err
	}
	defer session.close()
	return session.install(ctx)
}

// environmentSession runs the commands of one profile with a throwaway TMPDIR and database files.
type environmentSession struct {
	manager          *EnvironmentManager
	profile          string
	tempDir          string
	hasStartedDaemon bool
}

func (m *EnvironmentManager) newSession(profile string) (*environmentSession, error) {
	if m.toolUserErr != nil {
		return nil, environmentError("looking up the user "+toolUserName, m.toolUserErr.Error())
	}
	tempDir, err := os.MkdirTemp("", environmentTempPrefix)
	if err != nil {
		return nil, environmentError("creating a temp directory", err.Error())
	}
	if m.toolUser != nil {
		if err := os.Chown(tempDir, int(m.toolUser.Uid), int(m.toolUser.Gid)); err != nil {
			_ = os.RemoveAll(tempDir)
			return nil, environmentError("creating a temp directory", err.Error())
		}
	}
	return &environmentSession{manager: m, profile: profile, tempDir: tempDir}, nil
}

func (s *environmentSession) install(ctx context.Context) (AgentEnvironment, error) {
	vars, err := queryMise[map[string]string](ctx, s, "env", "--json")
	if err != nil {
		return AgentEnvironment{}, err
	}
	for name, value := range vars {
		for _, secret := range EnvSecrets([]string{name + "=" + value}) {
			s.manager.secrets.Add(secret)
			s.manager.redactSecret(secret)
		}
	}
	if err := s.installSystemPackages(ctx); err != nil {
		return AgentEnvironment{}, err
	}
	if _, err := s.mise(ctx, "install"); err != nil {
		return AgentEnvironment{}, err
	}
	daemons, err := queryMise[[]declaredDaemon](ctx, s, "daemons", "ls", "--json")
	if err != nil {
		return AgentEnvironment{}, err
	}
	if len(daemons) > 0 {
		if err := s.installSupervisor(ctx); err != nil {
			return AgentEnvironment{}, err
		}
	}
	if err := s.runTaskIfDeclared(ctx, installTaskName); err != nil {
		return AgentEnvironment{}, err
	}
	tools, err := queryMise[map[string][]installedTool](ctx, s, "ls", "--current", "--json")
	if err != nil {
		return AgentEnvironment{}, err
	}
	return AgentEnvironment{Tools: toolNames(tools), Services: serviceNames(daemons)}, nil
}

// installSupervisor asks first: installing even an installed version needs the network.
func (s *environmentSession) installSupervisor(ctx context.Context) error {
	if _, err := s.mise(ctx, "where", "pitchfork@"+pitchforkVersion); err == nil {
		return nil
	}
	_, err := s.mise(ctx, "install", "pitchfork@"+pitchforkVersion)
	return err
}

func (s *environmentSession) installSystemPackages(ctx context.Context) error {
	if !s.manager.isRoot {
		log.Warn().Msg("the gateway does not run as root, system packages of the agent environment are not installed")
		return nil
	}
	// Finishes what a container stopped in the middle of an install left behind.
	if _, err := s.runAsRoot(ctx, "dpkg", "--configure", "-a"); err != nil {
		return err
	}
	_, err := s.runAsRoot(ctx, s.manager.miseBinary, "bootstrap", "packages", "apply")
	return err
}

func (s *environmentSession) start(ctx context.Context) (*AgentEnvironment, error) {
	ctx, cancel := context.WithTimeout(ctx, environmentStartTimeout)
	defer cancel()
	daemons, err := queryMise[[]declaredDaemon](ctx, s, "daemons", "ls", "--json")
	if err != nil {
		return nil, err
	}
	if len(daemons) > 0 {
		s.hasStartedDaemon = true
		if _, err := s.mise(ctx, "daemons", "start"); err != nil {
			return nil, err
		}
	}
	if err := s.runTaskIfDeclared(ctx, setupTaskName); err != nil {
		return nil, err
	}
	vars, err := queryMise[map[string]string](ctx, s, "env", "--json")
	if err != nil {
		return nil, err
	}
	tools, err := queryMise[map[string][]installedTool](ctx, s, "ls", "--current", "--json")
	if err != nil {
		return nil, err
	}
	if missing := missingTools(tools); len(missing) > 0 {
		return nil, environmentError("checking the tools", "not installed: "+strings.Join(missing, ", "))
	}
	return &AgentEnvironment{
		Path:     cmp.Or(vars["PATH"], os.Getenv("PATH")),
		Vars:     agentVars(vars),
		Tools:    toolNames(tools),
		Services: serviceNames(daemons),
	}, nil
}

// close stops the databases and removes their data. It runs after a cancelled stage too, so it has its own time limit.
func (s *environmentSession) close() {
	if s.hasStartedDaemon {
		ctx, cancel := context.WithTimeout(context.Background(), environmentStopTimeout)
		defer cancel()
		if _, err := s.mise(ctx, "daemons", "stop"); err != nil {
			log.Warn().Err(err).Msg("stopping the databases of the agent environment failed")
		}
		if _, err := s.mise(ctx, "x", "pitchfork@"+pitchforkVersion, "--", "pitchfork", "supervisor", "stop"); err != nil {
			log.Warn().Err(err).Msg("stopping the database supervisor of the agent environment failed")
		}
		s.killLeftovers()
	}
	if err := os.RemoveAll(s.tempDir); err != nil {
		log.Warn().Err(err).Msg("removing the temp directory of the agent environment failed")
	}
}

// killLeftovers kills every process of the tool user. It must never run as another user.
func (s *environmentSession) killLeftovers() {
	if s.manager.toolUser == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), killLeftoversTimeout)
	defer cancel()
	// It fails when nothing is left, which is the usual case.
	_, _ = s.runAsToolUser(ctx, "sh", "-c", "kill -9 -1")
}

func (s *environmentSession) runTaskIfDeclared(ctx context.Context, name string) error {
	tasks, err := queryMise[[]declaredTask](ctx, s, "tasks", "ls", "--json")
	if err != nil {
		return err
	}
	if !slices.ContainsFunc(tasks, func(task declaredTask) bool { return task.Name == name }) {
		return nil
	}
	_, err = s.mise(ctx, "run", name)
	return err
}

type declaredDaemon struct {
	Name string `json:"name"`
	Port int    `json:"port"`
}

type declaredTask struct {
	Name string `json:"name"`
}

type installedTool struct {
	Version   string `json:"version"`
	Installed bool   `json:"installed"`
}

func agentVars(vars map[string]string) []string {
	var entries []string
	for name, value := range vars {
		isReserved := slices.ContainsFunc(reservedVarPrefixes, func(prefix string) bool { return strings.HasPrefix(name, prefix) })
		if name == "PATH" || isReserved {
			continue
		}
		entries = append(entries, name+"="+value)
	}
	slices.Sort(entries)
	return entries
}

func toolNames(tools map[string][]installedTool) []string {
	return toolsWhere(tools, true)
}

func missingTools(tools map[string][]installedTool) []string {
	return toolsWhere(tools, false)
}

func toolsWhere(tools map[string][]installedTool, installed bool) []string {
	var names []string
	for name, versions := range tools {
		for _, tool := range versions {
			if tool.Installed == installed {
				names = append(names, name+" "+tool.Version)
			}
		}
	}
	slices.Sort(names)
	return names
}

func serviceNames(daemons []declaredDaemon) []string {
	names := make([]string, 0, len(daemons))
	for _, daemon := range daemons {
		if daemon.Port == 0 {
			names = append(names, daemon.Name)
			continue
		}
		names = append(names, fmt.Sprintf("%s 127.0.0.1:%d", daemon.Name, daemon.Port))
	}
	slices.Sort(names)
	return names
}

func queryMise[T any](ctx context.Context, s *environmentSession, args ...string) (T, error) {
	var answer T
	raw, err := s.mise(ctx, args...)
	if err != nil {
		return answer, err
	}
	if err := json.Unmarshal(raw, &answer); err != nil {
		return answer, environmentError("reading the output of mise "+strings.Join(args, " "), err.Error())
	}
	return answer, nil
}

func environmentError(step, detail string) error {
	return &AgentError{Code: ErrCodeEnvironmentFailed, Detail: step + ": " + detail}
}
