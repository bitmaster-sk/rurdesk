package agent

import (
	"context"
	"errors"
	"maps"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	healthUrlA = "http://gateway-a"
	healthUrlB = "http://gateway-b"
)

type fakeGateways struct {
	mu      sync.Mutex
	urls    map[int64]string
	loadErr error
	down    map[string]bool
	// blocked holds the probe of a URL until its channel closes.
	blocked map[string]chan struct{}
	now     time.Time
}

func (f *fakeGateways) LoadActiveUrls(context.Context) (map[int64]string, error) {
	return maps.Clone(f.urls), f.loadErr
}

func (f *fakeGateways) CheckHealth(ctx context.Context, gatewayUrl string) error {
	f.mu.Lock()
	isDown, blocked := f.down[gatewayUrl], f.blocked[gatewayUrl]
	f.mu.Unlock()
	if blocked != nil {
		<-blocked
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if isDown {
		return errors.New("refused")
	}
	return nil
}

func newFakeGateways() (*fakeGateways, *GatewayHealth) {
	fake := &fakeGateways{
		urls:    map[int64]string{1: healthUrlA, 2: healthUrlB},
		down:    map[string]bool{},
		blocked: map[string]chan struct{}{},
		now:     time.Date(2026, 12, 29, 9, 0, 0, 0, time.UTC),
	}
	health := NewGatewayHealth(fake, fake)
	health.now = func() time.Time { return fake.now }
	return fake, health
}

// probe runs the ticks one minute apart and returns the time of the first one.
func (f *fakeGateways) probe(t *testing.T, health *GatewayHealth, ticks int) time.Time {
	t.Helper()
	f.now = f.now.Add(time.Minute)
	first := f.now
	for i := range ticks {
		if i > 0 {
			f.now = f.now.Add(time.Minute)
		}
		require.NoError(t, health.TickOnce(context.Background()))
	}
	return first
}

func TestGatewayIsOfflineSinceTheFirstOfThreeFailures(t *testing.T) {
	fake, health := newFakeGateways()
	fake.down[healthUrlA] = true

	since := fake.probe(t, health, 2)
	assert.Empty(t, health.OfflineSince())

	fake.probe(t, health, 1)
	assert.Equal(t, map[int64]time.Time{1: since}, health.OfflineSince())

	fake.probe(t, health, 4)
	assert.Equal(t, map[int64]time.Time{1: since}, health.OfflineSince())
}

func TestOneGoodAnswerEndsTheOutage(t *testing.T) {
	fake, health := newFakeGateways()
	fake.down[healthUrlA] = true
	fake.probe(t, health, 3)

	fake.down[healthUrlA] = false
	fake.probe(t, health, 1)
	assert.Empty(t, health.OfflineSince())

	fake.down[healthUrlA] = true
	since := fake.probe(t, health, 3)
	assert.Equal(t, map[int64]time.Time{1: since}, health.OfflineSince())
}

func TestFailuresMustFollowEachOther(t *testing.T) {
	fake, health := newFakeGateways()
	for range 3 {
		fake.down[healthUrlA] = true
		fake.probe(t, health, 2)
		fake.down[healthUrlA] = false
		fake.probe(t, health, 1)
	}
	assert.Empty(t, health.OfflineSince())
}

func TestChangedGatewayUrlStartsFromZero(t *testing.T) {
	fake, health := newFakeGateways()
	fake.down[healthUrlA] = true
	fake.probe(t, health, 3)

	const moved = "http://gateway-moved"
	fake.urls[1] = moved
	fake.down[moved] = true
	since := fake.probe(t, health, 2)
	assert.Empty(t, health.OfflineSince())

	fake.probe(t, health, 1)
	assert.Equal(t, map[int64]time.Time{1: since}, health.OfflineSince())
}

func TestRemovedGatewayIsForgotten(t *testing.T) {
	fake, health := newFakeGateways()
	fake.down[healthUrlA] = true
	fake.probe(t, health, 3)

	delete(fake.urls, 1)
	fake.probe(t, health, 1)
	assert.Empty(t, health.OfflineSince())

	fake.urls[1] = healthUrlA
	fake.probe(t, health, 2)
	assert.Empty(t, health.OfflineSince())
}

func TestFailedLoadKeepsTheResults(t *testing.T) {
	fake, health := newFakeGateways()
	fake.down[healthUrlA] = true
	since := fake.probe(t, health, 3)

	fake.loadErr = errors.New("database is down")
	require.Error(t, health.TickOnce(context.Background()))
	assert.Equal(t, map[int64]time.Time{1: since}, health.OfflineSince())
}

func TestCancelledProbeIsNotAFailure(t *testing.T) {
	fake, health := newFakeGateways()
	fake.down[healthUrlA] = true
	fake.probe(t, health, 2)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_ = health.TickOnce(ctx)
	assert.Empty(t, health.OfflineSince())
}

func TestSlowGatewayDoesNotHoldTheOthers(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		fake, health := newFakeGateways()
		fake.down[healthUrlA] = true
		fake.down[healthUrlB] = true
		since := fake.probe(t, health, 2)

		release := make(chan struct{})
		fake.blocked[healthUrlA] = release
		done := make(chan error, 1)
		go func() { done <- health.TickOnce(context.Background()) }()
		synctest.Wait()
		assert.Equal(t, map[int64]time.Time{2: since}, health.OfflineSince())

		close(release)
		require.NoError(t, <-done)
		assert.Equal(t, map[int64]time.Time{1: since, 2: since}, health.OfflineSince())
	})
}

func TestStartProbesAtOnceAndThenEveryInterval(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		fake, health := newFakeGateways()
		health.now = time.Now
		fake.down[healthUrlA] = true
		started := time.Now()
		ctx, cancel := context.WithCancel(context.Background())
		go health.Start(ctx)

		time.Sleep(2*gatewayHealthInterval - time.Second)
		assert.Empty(t, health.OfflineSince())
		time.Sleep(2 * time.Second)
		since := health.OfflineSince()
		require.Contains(t, since, int64(1))
		assert.True(t, started.Equal(since[1]))

		cancel()
		synctest.Wait()
	})
}
