package common

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type thinkingCall struct {
	seq    int
	events []ThinkingEvent
}

type fakeThinkingSender struct {
	mu           sync.Mutex
	calls        []thinkingCall
	err          error
	failuresLeft int
	delay        time.Duration
	secrets      []string
}

func (f *fakeThinkingSender) RedactSecrets(text string) string {
	for _, secret := range f.secrets {
		text = strings.ReplaceAll(text, secret, redactedSecret)
	}
	return text
}

func (f *fakeThinkingSender) SendThinking(_ context.Context, _ int64, seq int, events []ThinkingEvent) error {
	if f.delay > 0 {
		time.Sleep(f.delay)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, thinkingCall{seq: seq, events: events})
	if f.failuresLeft > 0 {
		f.failuresLeft--
		return errors.New("status 502")
	}
	return f.err
}

func (f *fakeThinkingSender) snapshot() []thinkingCall {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]thinkingCall(nil), f.calls...)
}

func waitForCalls(t *testing.T, sender *fakeThinkingSender, want int) []thinkingCall {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if calls := sender.snapshot(); len(calls) >= want {
			return calls
		}
		time.Sleep(2 * time.Millisecond)
	}
	t.Fatalf("expected at least %d send(s), got %d", want, len(sender.snapshot()))
	return nil
}

func TestThinkingBatcher_FlushesOnSize(t *testing.T) {
	sender := &fakeThinkingSender{}
	batcher := NewThinkingBatcher(sender, 7, ThinkingLimits{})
	batcher.flushInterval = time.Hour
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	batcher.Start(ctx)
	defer batcher.Stop()

	batcher.Add(ThinkingEvent{Kind: "thinking", Text: strings.Repeat("x", thinkingFlushBytes+1)})

	calls := waitForCalls(t, sender, 1)
	if calls[0].seq != 1 {
		t.Errorf("seq = %d, want 1", calls[0].seq)
	}
	if len(calls[0].events) != 1 {
		t.Fatalf("events = %d, want 1", len(calls[0].events))
	}
	if calls[0].events[0].At == 0 {
		t.Error("event timestamp not stamped")
	}
}

func TestThinkingBatcher_FlushesOnInterval(t *testing.T) {
	sender := &fakeThinkingSender{}
	batcher := NewThinkingBatcher(sender, 7, ThinkingLimits{})
	batcher.flushInterval = 5 * time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	batcher.Start(ctx)
	defer batcher.Stop()

	batcher.Add(ThinkingEvent{Kind: "tool", Tool: "read"})

	calls := waitForCalls(t, sender, 1)
	if len(calls[0].events) != 1 || calls[0].events[0].Tool != "read" {
		t.Errorf("unexpected batch: %+v", calls[0].events)
	}
}

func TestThinkingBatcher_SequenceIncrements(t *testing.T) {
	sender := &fakeThinkingSender{}
	batcher := NewThinkingBatcher(sender, 7, ThinkingLimits{})
	batcher.flushInterval = 5 * time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	batcher.Start(ctx)
	defer batcher.Stop()

	batcher.Add(ThinkingEvent{Kind: "thinking", Text: "one"})
	waitForCalls(t, sender, 1)
	batcher.Add(ThinkingEvent{Kind: "thinking", Text: "two"})
	calls := waitForCalls(t, sender, 2)

	if calls[0].seq != 1 || calls[1].seq != 2 {
		t.Errorf("seqs = %d,%d, want 1,2", calls[0].seq, calls[1].seq)
	}
}

func TestThinkingBatcher_OverflowDropsOldest(t *testing.T) {
	sender := &fakeThinkingSender{}
	batcher := NewThinkingBatcher(sender, 7, ThinkingLimits{})
	batcher.flushInterval = time.Hour
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	batcher.Start(ctx)

	for i := 0; i < thinkingMaxPending+20; i++ {
		batcher.Add(ThinkingEvent{Kind: "tool", Tool: "t"})
	}
	batcher.Stop()

	calls := sender.snapshot()
	if len(calls) != 1 {
		t.Fatalf("sends = %d, want 1", len(calls))
	}
	if len(calls[0].events) != thinkingMaxPending {
		t.Errorf("events = %d, want %d", len(calls[0].events), thinkingMaxPending)
	}
	if batcher.DroppedCount() != 20 {
		t.Errorf("dropped = %d, want 20", batcher.DroppedCount())
	}
}

func TestThinkingBatcher_StopFlushesTail(t *testing.T) {
	sender := &fakeThinkingSender{}
	batcher := NewThinkingBatcher(sender, 7, ThinkingLimits{})
	batcher.flushInterval = time.Hour
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	batcher.Start(ctx)

	batcher.Add(ThinkingEvent{Kind: "thinking", Text: "tail"})
	batcher.Stop()

	calls := sender.snapshot()
	if len(calls) != 1 || len(calls[0].events) != 1 || calls[0].events[0].Text != "tail" {
		t.Fatalf("tail not flushed: %+v", calls)
	}
}

func TestThinkingBatcher_ResendsAfterTransientFailure(t *testing.T) {
	sender := &fakeThinkingSender{failuresLeft: 2}
	batcher := NewThinkingBatcher(sender, 7, ThinkingLimits{})
	batcher.flushInterval = 5 * time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	batcher.Start(ctx)

	batcher.Add(ThinkingEvent{Kind: "thinking", Text: "one"})
	calls := waitForCalls(t, sender, 3)

	for index, call := range calls[:3] {
		if call.seq != 1 {
			t.Errorf("call %d seq = %d, want 1 (a resend keeps its seq)", index, call.seq)
		}
		if len(call.events) != 1 || call.events[0].Text != "one" {
			t.Errorf("call %d events = %+v, want the original batch", index, call.events)
		}
	}

	batcher.Add(ThinkingEvent{Kind: "thinking", Text: "two"})
	calls = waitForCalls(t, sender, 4)
	last := calls[len(calls)-1]
	if last.seq != 2 || len(last.events) != 1 || last.events[0].Text != "two" {
		t.Errorf("after recovery got seq %d %+v, want seq 2 carrying \"two\"", last.seq, last.events)
	}
}

func TestThinkingBatcher_DisablesAfterRepeatedFailures(t *testing.T) {
	sender := &fakeThinkingSender{err: errors.New("status 404")}
	batcher := NewThinkingBatcher(sender, 7, ThinkingLimits{})
	batcher.flushInterval = time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	batcher.Start(ctx)

	batcher.Add(ThinkingEvent{Kind: "thinking", Text: "one"})
	waitForCalls(t, sender, thinkingMaxFailures)
	batcher.Add(ThinkingEvent{Kind: "thinking", Text: "two"})
	time.Sleep(30 * time.Millisecond)
	batcher.Stop()

	if calls := sender.snapshot(); len(calls) != thinkingMaxFailures {
		t.Errorf("sends = %d, want %d (relay disabled after the retries)", len(calls), thinkingMaxFailures)
	}
}

func TestThinkingBatcher_AddNeverBlocksOnSlowSender(t *testing.T) {
	sender := &fakeThinkingSender{delay: 200 * time.Millisecond}
	batcher := NewThinkingBatcher(sender, 7, ThinkingLimits{})
	batcher.flushInterval = time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	batcher.Start(ctx)
	defer batcher.Stop()

	start := time.Now()
	for i := 0; i < 500; i++ {
		batcher.Add(ThinkingEvent{Kind: "thinking", Text: "chunk"})
	}
	if elapsed := time.Since(start); elapsed > 100*time.Millisecond {
		t.Errorf("Add blocked for %v", elapsed)
	}
}

func TestThinkingBatcher_NilSenderIsInert(_ *testing.T) {
	batcher := NewThinkingBatcher(nil, 7, ThinkingLimits{})
	batcher.Add(ThinkingEvent{Kind: "thinking", Text: "x"})
	batcher.Stop()
}

func sendAndStop(sender ThinkingSender, limits ThinkingLimits, events ...ThinkingEvent) {
	batcher := NewThinkingBatcher(sender, 7, limits)
	batcher.flushInterval = time.Hour
	batcher.Start(context.Background())
	for _, event := range events {
		batcher.Add(event)
	}
	batcher.Stop()
}

func sentEvents(calls []thinkingCall) []ThinkingEvent {
	var events []ThinkingEvent
	for _, call := range calls {
		events = append(events, call.events...)
	}
	return events
}

func TestThinkingBatcher_MasksASecretBeforeTruncating(t *testing.T) {
	secret := "ghp_" + strings.Repeat("s", 40)
	// The cap falls in the middle of the secret.
	command := strings.Repeat("a", ToolDetailMaxBytes-10) + secret + " tail"
	sender := &fakeThinkingSender{secrets: []string{secret}}

	sendAndStop(sender, ThinkingLimits{}, ThinkingEvent{Kind: ThinkingKindTool, Tool: "WebFetch", Text: command})

	events := sentEvents(sender.snapshot())
	if len(events) != 1 {
		t.Fatalf("events = %d, want 1", len(events))
	}
	if strings.Contains(events[0].Text, "ghp_") {
		t.Errorf("text %q leaks part of the secret", events[0].Text)
	}
	if want := strings.Repeat("a", ToolDetailMaxBytes-10) + "*** tail"; events[0].Text != want {
		t.Errorf("text = %q, want %q", events[0].Text, want)
	}
}

func TestThinkingBatcher_TruncatesToolDetailByKind(t *testing.T) {
	limits := ThinkingLimits{CommandMaxBytes: 1024, BatchMaxBytes: 64 * 1024}
	long := strings.Repeat("x", 4096)
	cases := []struct {
		name  string
		event ThinkingEvent
		want  string
	}{
		{name: "command", event: ThinkingEvent{Kind: ThinkingKindTool, Tool: "Bash", Text: long, DetailKind: DetailCommand}, want: long[:1024] + "…"},
		{name: "short", event: ThinkingEvent{Kind: ThinkingKindTool, Tool: "WebFetch", Text: long, DetailKind: DetailShort}, want: long[:ToolDetailMaxBytes] + "…"},
		{name: "tool without a kind", event: ThinkingEvent{Kind: ThinkingKindTool, Tool: "mcp", Text: long}, want: long[:ToolDetailMaxBytes] + "…"},
		{name: "command under the cap", event: ThinkingEvent{Kind: ThinkingKindTool, Tool: "Bash", Text: "ls\npwd", DetailKind: DetailCommand}, want: "ls\npwd"},
		{name: "thinking text", event: ThinkingEvent{Kind: ThinkingKindThinking, Text: long}, want: long},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			sender := &fakeThinkingSender{}

			sendAndStop(sender, limits, testCase.event)

			events := sentEvents(sender.snapshot())
			if len(events) != 1 || events[0].Text != testCase.want {
				t.Fatalf("sent %+v, want one event with text of %d bytes", events, len(testCase.want))
			}
		})
	}
}

func TestThinkingBatcher_DefaultCommandCap(t *testing.T) {
	sender := &fakeThinkingSender{}
	command := strings.Repeat("y", 20*1024)

	sendAndStop(sender, ThinkingLimits{}, ThinkingEvent{Kind: ThinkingKindTool, Tool: "Bash", Text: command, DetailKind: DetailCommand})

	events := sentEvents(sender.snapshot())
	if len(events) != 1 || events[0].Text != command[:16*1024]+"…" {
		t.Fatalf("sent %d events, want the command cut to 16 KB", len(events))
	}
}

func eventSize(event ThinkingEvent) int {
	return len(event.Tool) + len(event.Text)
}

func TestThinkingBatcher_SplitsPendingIntoBatchesUnderTheCap(t *testing.T) {
	const eventBytes = 100 * 1024
	limits := ThinkingLimits{CommandMaxBytes: 16 * 1024, BatchMaxBytes: 256 * 1024}
	sender := &fakeThinkingSender{}
	batcher := NewThinkingBatcher(sender, 7, limits)
	batcher.flushInterval = time.Hour
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	batcher.mu.Lock()
	for index := range 10 {
		// Queued before Start so the first flush sees all of them at once.
		text := string(rune('a'+index)) + strings.Repeat("z", eventBytes-1)
		batcher.pending = append(batcher.pending, ThinkingEvent{Kind: ThinkingKindThinking, Text: text, At: 1})
		batcher.pendingBytes += eventBytes
	}
	batcher.mu.Unlock()
	batcher.Start(ctx)
	defer batcher.Stop()
	batcher.wake <- struct{}{}

	calls := waitForCalls(t, sender, 5)

	var events []ThinkingEvent
	for index, call := range calls {
		if call.seq != index+1 {
			t.Errorf("call %d seq = %d, want %d", index, call.seq, index+1)
		}
		size := 0
		for _, event := range call.events {
			size += eventSize(event)
		}
		if size > limits.BatchMaxBytes {
			t.Errorf("call %d carries %d bytes, want at most %d", index, size, limits.BatchMaxBytes)
		}
		events = append(events, call.events...)
	}
	if len(events) != 10 {
		t.Fatalf("events = %d, want 10", len(events))
	}
	for index, event := range events {
		if event.Text[0] != byte('a'+index) {
			t.Errorf("event %d starts with %q, want %q", index, event.Text[0], byte('a'+index))
		}
	}
}

func TestThinkingBatcher_SendsAnEventLargerThanTheBatchAlone(t *testing.T) {
	limits := ThinkingLimits{CommandMaxBytes: 1024, BatchMaxBytes: 2048}
	sender := &fakeThinkingSender{}

	sendAndStop(sender, limits,
		ThinkingEvent{Kind: ThinkingKindThinking, Text: "before"},
		ThinkingEvent{Kind: ThinkingKindThinking, Text: strings.Repeat("t", 4096)},
		ThinkingEvent{Kind: ThinkingKindThinking, Text: "after"},
	)

	calls := sender.snapshot()
	if len(calls) != 3 {
		t.Fatalf("sends = %d, want 3", len(calls))
	}
	if len(calls[1].events) != 1 || len(calls[1].events[0].Text) != 4096 {
		t.Errorf("second batch = %d events, want the large event alone", len(calls[1].events))
	}
}

func TestThinkingBatcher_StopSendsEveryBatch(t *testing.T) {
	limits := ThinkingLimits{CommandMaxBytes: 1024, BatchMaxBytes: 1024}
	sender := &fakeThinkingSender{}
	var events []ThinkingEvent
	for range 7 {
		events = append(events, ThinkingEvent{Kind: ThinkingKindThinking, Text: strings.Repeat("p", 600)})
	}

	sendAndStop(sender, limits, events...)

	if got := len(sentEvents(sender.snapshot())); got != 7 {
		t.Errorf("sent events = %d, want 7", got)
	}
}

func TestThinkingBatcher_StopRetriesTheLastBatchOnce(t *testing.T) {
	sender := &fakeThinkingSender{failuresLeft: 1}

	sendAndStop(sender, ThinkingLimits{}, ThinkingEvent{Kind: ThinkingKindThinking, Text: "last"})

	calls := sender.snapshot()
	if len(calls) != 2 || calls[1].seq != calls[0].seq || calls[1].events[0].Text != "last" {
		t.Fatalf("calls = %+v, want the failed batch resent with its seq", calls)
	}
}

func TestThinkingBatcher_StopGivesUpAfterTwoFailuresInARow(t *testing.T) {
	limits := ThinkingLimits{CommandMaxBytes: 1024, BatchMaxBytes: 1024}
	sender := &fakeThinkingSender{err: errors.New("status 502")}

	sendAndStop(sender, limits,
		ThinkingEvent{Kind: ThinkingKindThinking, Text: strings.Repeat("a", 800)},
		ThinkingEvent{Kind: ThinkingKindThinking, Text: strings.Repeat("b", 800)},
	)

	if calls := sender.snapshot(); len(calls) != 2 {
		t.Errorf("sends = %d, want 2", len(calls))
	}
}

func TestThinkingBatcher_TrackerClientMasksEnvSecretsInThinkingOnly(t *testing.T) {
	var body struct {
		Events []ThinkingEvent `json:"events"`
	}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		_ = json.NewDecoder(request.Body).Decode(&body)
		writer.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(server.Close)
	client := NewTrackerClient(&Config{TrackerAPIUrl: server.URL, WebhookSecret: []byte("secret"), AgentApiKey: "agent-key"})
	client.RedactEnvSecrets([]string{"PROVIDER_API_KEY=sk-provider-123456"})

	sendAndStop(client, ThinkingLimits{}, ThinkingEvent{
		Kind: ThinkingKindTool, Tool: "Bash", DetailKind: DetailCommand,
		Text: "curl -H 'x-api-key: sk-provider-123456' \\\n  https://api.example.test",
	})

	if len(body.Events) != 1 {
		t.Fatalf("events = %+v, want 1", body.Events)
	}
	if want := "curl -H 'x-api-key: ***' \\\n  https://api.example.test"; body.Events[0].Text != want {
		t.Errorf("text = %q, want %q", body.Events[0].Text, want)
	}
}
