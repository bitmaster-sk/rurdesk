package report

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestLimiter(t *testing.T) {
	limiter := newRequestLimiter(2)
	attempt := func(idUser int64) (func(), error) {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
		defer cancel()
		return limiter.acquire(ctx, idUser)
	}
	releaseFirst, err := attempt(1)
	require.NoError(t, err)
	_, err = attempt(1)
	require.ErrorIs(t, err, context.DeadlineExceeded, "one request per user")
	releaseSecond, err := attempt(2)
	require.NoError(t, err)
	_, err = attempt(3)
	require.ErrorIs(t, err, context.DeadlineExceeded, "two requests per process")

	releaseFirst()
	releaseThird, err := attempt(3)
	require.NoError(t, err)
	releaseSecond()
	releaseThird()
	require.Empty(t, limiter.users)
	require.Empty(t, limiter.process)
}
