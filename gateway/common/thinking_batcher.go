package common

import (
	"context"
	"sync"
	"time"

	"github.com/rs/zerolog/log"
)

const (
	thinkingFlushBytes = 2 * 1024
	thinkingMaxPending = 256
	// Must stay above the tracker client's own timeout, or a slow tracker is cut
	// off here instead of failing there with its status.
	thinkingSendTimeout = 20 * time.Second
	thinkingMaxFailures = 5
	// Consecutive failures after which Stop gives up on the remaining events.
	thinkingStopMaxFailures = 2
)

// Kinds of a ThinkingEvent, matching the tracker's model.ThinkingKind* values.
const (
	ThinkingKindThinking = "thinking"
	ThinkingKindTool     = "tool"
)

// DetailKind picks the cap of a tool event's detail.
type DetailKind int

const (
	DetailShort DetailKind = iota
	DetailCommand
)

type ThinkingEvent struct {
	Kind       string     `json:"kind"`
	Text       string     `json:"text,omitempty"`
	Tool       string     `json:"tool,omitempty"`
	At         int64      `json:"at"`
	DetailKind DetailKind `json:"-"`
}

func (e ThinkingEvent) size() int {
	return len(e.Tool) + len(e.Text)
}

// ThinkingLimits caps a shell command's detail and one batch, in bytes; zero
// values mean the defaults.
type ThinkingLimits struct {
	CommandMaxBytes int
	BatchMaxBytes   int
}

type ThinkingSender interface {
	SendThinking(ctx context.Context, idTask int64, seq int, events []ThinkingEvent) error
	RedactSecrets(text string) string
}

type ThinkingBatcher struct {
	sender ThinkingSender
	idTask int64
	limits ThinkingLimits

	flushInterval time.Duration

	mu           sync.Mutex
	pending      []ThinkingEvent
	pendingBytes int
	dropped      int
	seq          int
	isDisabled   bool
	retry        []ThinkingEvent
	retrySeq     int
	failures     int

	isStarted bool
	wake      chan struct{}
	stopOnce  sync.Once
	stopped   chan struct{}
	done      chan struct{}
}

func NewThinkingBatcher(sender ThinkingSender, idTask int64, limits ThinkingLimits) *ThinkingBatcher {
	if limits.CommandMaxBytes == 0 {
		limits.CommandMaxBytes = defaultThinkingCommandMaxKb * 1024
	}
	if limits.BatchMaxBytes == 0 {
		limits.BatchMaxBytes = defaultThinkingBatchMaxKb * 1024
	}
	return &ThinkingBatcher{
		sender:        sender,
		idTask:        idTask,
		limits:        limits,
		flushInterval: time.Second,
		wake:          make(chan struct{}, 1),
		stopped:       make(chan struct{}),
		done:          make(chan struct{}),
	}
}

func (b *ThinkingBatcher) Start(ctx context.Context) {
	if b.sender == nil {
		return
	}
	b.mu.Lock()
	b.isStarted = true
	b.mu.Unlock()
	go b.loop(ctx)
}

// Runs on the stream-scanning goroutine and must never block.
func (b *ThinkingBatcher) Add(event ThinkingEvent) {
	if b.sender == nil {
		return
	}
	if event.At == 0 {
		event.At = time.Now().UnixMilli()
	}
	// Masked before the cut, so a cut inside a secret cannot leave its start.
	event.Text = b.sender.RedactSecrets(event.Text)
	if event.Kind == ThinkingKindTool {
		maxBytes := ToolDetailMaxBytes
		if event.DetailKind == DetailCommand {
			maxBytes = b.limits.CommandMaxBytes
		}
		event.Text = TruncateToolDetail(event.Text, maxBytes)
	}

	b.mu.Lock()
	if b.isDisabled {
		b.mu.Unlock()
		return
	}
	if len(b.pending) == thinkingMaxPending {
		b.pendingBytes -= b.pending[0].size()
		b.pending = b.pending[1:]
		b.dropped++
	}
	b.pending = append(b.pending, event)
	b.pendingBytes += event.size()
	isFull := b.pendingBytes >= thinkingFlushBytes
	b.mu.Unlock()

	if isFull {
		b.signalWake()
	}
}

func (b *ThinkingBatcher) signalWake() {
	select {
	case b.wake <- struct{}{}:
	default:
	}
}

func (b *ThinkingBatcher) Stop() {
	b.stopOnce.Do(func() { close(b.stopped) })
	b.mu.Lock()
	isStarted := b.isStarted
	b.mu.Unlock()
	if !isStarted {
		return
	}
	<-b.done
}

func (b *ThinkingBatcher) DroppedCount() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.dropped
}

func (b *ThinkingBatcher) loop(ctx context.Context) {
	defer close(b.done)
	ticker := time.NewTicker(b.flushInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			b.flushAll()
			return
		case <-b.stopped:
			b.flushAll()
			return
		case <-ticker.C:
			_, _ = b.flush()
		case <-b.wake:
			_, _ = b.flush()
		}
	}
}

func (b *ThinkingBatcher) flushAll() {
	failures := 0
	for failures < thinkingStopMaxFailures {
		isAttempted, err := b.flush()
		if !isAttempted {
			return
		}
		if err != nil {
			failures++
			continue
		}
		failures = 0
	}
}

// flush sends the batch awaiting a resend, else the oldest pending events up to
// the batch cap. It reports whether there was anything to send.
func (b *ThinkingBatcher) flush() (bool, error) {
	b.mu.Lock()
	if b.isDisabled || (len(b.pending) == 0 && len(b.retry) == 0) {
		b.mu.Unlock()
		return false, nil
	}
	// A failed batch keeps its seq so the tracker can recognise the resend; every
	// effect on that side is guarded by it.
	batch, seq := b.retry, b.retrySeq
	if len(batch) == 0 {
		batch = b.takeBatch()
		b.seq++
		seq = b.seq
	}
	isBacklogged := b.pendingBytes >= thinkingFlushBytes
	b.mu.Unlock()
	if isBacklogged {
		b.signalWake()
	}

	ctx, cancel := context.WithTimeout(context.Background(), thinkingSendTimeout)
	defer cancel()
	err := b.sender.SendThinking(ctx, b.idTask, seq, batch)

	b.mu.Lock()
	defer b.mu.Unlock()
	if err == nil {
		b.retry = nil
		b.failures = 0
		return true, nil
	}
	b.failures++
	if b.failures >= thinkingMaxFailures {
		b.isDisabled = true
		b.pending = nil
		b.pendingBytes = 0
		b.retry = nil
		log.Warn().Int64("idTask", b.idTask).Err(err).Msg("thinking relay disabled for this task")
		return true, err
	}
	b.retry = batch
	b.retrySeq = seq
	return true, err
}

// takeBatch removes the oldest pending events up to the batch cap, at least
// one. Callers hold b.mu.
func (b *ThinkingBatcher) takeBatch() []ThinkingEvent {
	count, size := 0, 0
	for count < len(b.pending) {
		eventSize := b.pending[count].size()
		if count > 0 && size+eventSize > b.limits.BatchMaxBytes {
			break
		}
		size += eventSize
		count++
	}
	batch := b.pending[:count:count]
	b.pending = b.pending[count:]
	b.pendingBytes -= size
	return batch
}
