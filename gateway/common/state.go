package common

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/rs/zerolog/log"
)

const stateFileName = "state.json"

type stateData struct {
	RunDurations []time.Duration `json:"runDurations"`
}

// State persists gateway state across restarts.
type State struct {
	dir  string
	mu   sync.Mutex
	data stateData
}

// NewState loads the state kept in dir. Without a dir it stays in memory only.
func NewState(dir string) *State {
	s := &State{dir: dir}
	if dir != "" {
		s.load()
	}
	return s
}

func (s *State) load() {
	data, err := os.ReadFile(filepath.Join(s.dir, stateFileName))
	if err != nil {
		if !os.IsNotExist(err) {
			log.Warn().Err(err).Msg("failed to load state")
		}
		return
	}
	if err := json.Unmarshal(data, &s.data); err != nil {
		log.Warn().Err(err).Msg("failed to parse state file")
	}
}

func (s *State) save() {
	if s.dir == "" {
		return
	}
	data, err := json.Marshal(s.data)
	if err != nil {
		log.Error().Err(err).Msg("failed to marshal state")
		return
	}
	if err := os.MkdirAll(s.dir, 0o755); err != nil {
		log.Error().Err(err).Msg("failed to create state dir")
		return
	}
	if err := os.WriteFile(filepath.Join(s.dir, stateFileName), data, 0o644); err != nil {
		log.Error().Err(err).Msg("failed to write state")
	}
}

// RecordRunDuration appends a finished-run duration to the rolling window
// persisted on disk. Unread today; kept so an ETA/pacing feature can use it
// without re-introducing the schema.
func (s *State) RecordRunDuration(d time.Duration) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.RunDurations = append(s.data.RunDurations, d)
	if len(s.data.RunDurations) > 20 {
		s.data.RunDurations = s.data.RunDurations[len(s.data.RunDurations)-20:]
	}
	s.save()
}
