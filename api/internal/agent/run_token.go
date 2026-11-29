package agent

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/jackc/pgx/v5"
)

// MintRunToken returns a fresh run token and the hash stored on the run. Only the hash is persisted; the raw token goes to the gateway.
func MintRunToken() (string, []byte, error) {
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return "", nil, fmt.Errorf("generating run token: %w", err)
	}
	raw := extctx.RunTokenPrefix + hex.EncodeToString(secret)
	return raw, HashRunToken(raw), nil
}

func HashRunToken(raw string) []byte {
	sum := sha256.Sum256([]byte(raw))
	return sum[:]
}

// RunTokenAuth resolves a run token to the agent and the scope its run's kind gives it.
type RunTokenAuth struct {
	runRepo  *repository.AgentRunRepository
	userRepo *repository.UserRepository
	kinds    *RunKinds
}

func NewRunTokenAuth(
	runRepo *repository.AgentRunRepository,
	userRepo *repository.UserRepository,
	kinds *RunKinds,
) *RunTokenAuth {
	return &RunTokenAuth{
		runRepo:  runRepo,
		userRepo: userRepo,
		kinds:    kinds,
	}
}

// LookupRunToken returns nil, nil, nil when the token does not authenticate (unknown, expired,
// no active task, an agent that can no longer act, or no scope).
func (a *RunTokenAuth) LookupRunToken(ctx context.Context, rawToken string) (*model.User, *extctx.RunScope, error) {
	run, err := a.runRepo.LoadByRunTokenHash(ctx, HashRunToken(rawToken))
	if err != nil {
		return nil, nil, fmt.Errorf("looking up run token: %w", err)
	}
	if run == nil {
		return nil, nil, nil
	}
	agentUser, err := loadActiveUser(ctx, a.userRepo, run.IdUserAgent)
	if err != nil || agentUser == nil || !agentUser.IsAgent {
		return nil, nil, err
	}
	// Like an API key, a run token never carries admin rights.
	agentUser.IsAdmin = false
	scope, err := a.kinds.For(run).Scope(ctx, run)
	if err != nil || scope == nil {
		return nil, nil, err
	}
	return agentUser, scope, nil
}

// loadActiveUser returns nil for a missing or disabled user.
func loadActiveUser(ctx context.Context, userRepo *repository.UserRepository, idUser int64) (*model.User, error) {
	user, err := userRepo.LoadUser(ctx, idUser)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("loading user %d: %w", idUser, err)
	}
	if !user.IsActive {
		return nil, nil
	}
	return user, nil
}
