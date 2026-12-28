package report

import (
	"context"
	"sync"
)

// requestLimiter lets one report request per user and a few per process touch the database.
type requestLimiter struct {
	process chan struct{}
	mu      sync.Mutex
	users   map[int64]*userSlot
}

type userSlot struct {
	taken chan struct{}
	// refs counts the holder and the waiting requests; the last one removes the slot.
	refs int
}

func newRequestLimiter(processSlots int) *requestLimiter {
	return &requestLimiter{process: make(chan struct{}, max(processSlots, 1)), users: map[int64]*userSlot{}}
}

// acquire waits until ctx ends; release must be called only after a nil error.
func (l *requestLimiter) acquire(ctx context.Context, idUser int64) (release func(), err error) {
	slot := l.join(idUser)
	select {
	case slot.taken <- struct{}{}:
	case <-ctx.Done():
		l.leave(idUser, slot)
		return nil, ctx.Err()
	}
	releaseUser := func() {
		<-slot.taken
		l.leave(idUser, slot)
	}
	select {
	case l.process <- struct{}{}:
	case <-ctx.Done():
		releaseUser()
		return nil, ctx.Err()
	}
	return func() {
		<-l.process
		releaseUser()
	}, nil
}

func (l *requestLimiter) join(idUser int64) *userSlot {
	l.mu.Lock()
	defer l.mu.Unlock()
	slot := l.users[idUser]
	if slot == nil {
		slot = &userSlot{taken: make(chan struct{}, 1)}
		l.users[idUser] = slot
	}
	slot.refs++
	return slot
}

func (l *requestLimiter) leave(idUser int64, slot *userSlot) {
	l.mu.Lock()
	defer l.mu.Unlock()
	slot.refs--
	if slot.refs == 0 {
		delete(l.users, idUser)
	}
}
