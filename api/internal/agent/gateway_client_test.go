package agent

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type recordingGateway struct {
	mu        sync.Mutex
	eventIds  []string
	failFirst int
}

func (g *recordingGateway) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.eventIds = append(g.eventIds, r.Header.Get("X-Tracker-Event-Id"))
	if len(g.eventIds) <= g.failFirst {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	w.WriteHeader(http.StatusOK)
}

func (g *recordingGateway) receivedEventIds() []string {
	g.mu.Lock()
	defer g.mu.Unlock()
	return append([]string(nil), g.eventIds...)
}

func startRecordingGateway(t *testing.T, failFirst int) (*recordingGateway, *model.AgentGateway) {
	recorder := &recordingGateway{failFirst: failFirst}
	server := httptest.NewServer(recorder)
	t.Cleanup(server.Close)
	return recorder, &model.AgentGateway{GatewayUrl: server.URL, WebhookSecret: []byte("secret")}
}

var testBackoffs = []time.Duration{time.Millisecond, time.Millisecond, time.Millisecond}

func TestDeliverEventRetriesWithTheSameEventId(t *testing.T) {
	recorder, gateway := startRecordingGateway(t, 2)

	err := NewGatewayClient().DeliverEvent(context.Background(), gateway, WebhookEvent{IdRun: 1, Event: "cancelled"}, testBackoffs)

	require.NoError(t, err)
	ids := recorder.receivedEventIds()
	require.Len(t, ids, 3)
	assert.NotEmpty(t, ids[0])
	assert.Equal(t, ids[0], ids[1])
	assert.Equal(t, ids[0], ids[2])
}

func TestDeliverEventUsesANewEventIdPerDelivery(t *testing.T) {
	recorder, gateway := startRecordingGateway(t, 0)
	client := NewGatewayClient()
	event := WebhookEvent{IdRun: 1, Event: "cancelled"}

	require.NoError(t, client.DeliverEvent(context.Background(), gateway, event, testBackoffs))
	require.NoError(t, client.DeliverEvent(context.Background(), gateway, event, testBackoffs))

	ids := recorder.receivedEventIds()
	require.Len(t, ids, 2)
	assert.NotEqual(t, ids[0], ids[1])
}

func TestDeliverEventFailsAfterAllAttempts(t *testing.T) {
	recorder, gateway := startRecordingGateway(t, len(testBackoffs))

	err := NewGatewayClient().DeliverEvent(context.Background(), gateway, WebhookEvent{IdRun: 1, Event: "cancelled"}, testBackoffs)

	require.Error(t, err)
	assert.Len(t, recorder.receivedEventIds(), len(testBackoffs))
}

type probedGateway struct {
	status      int
	mu          sync.Mutex
	requests    []string
	connections int
}

func startProbedGateway(t *testing.T, status int) (*probedGateway, string) {
	gateway := &probedGateway{status: status}
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gateway.mu.Lock()
		defer gateway.mu.Unlock()
		gateway.requests = append(gateway.requests, r.Method+" "+r.URL.Path)
		w.WriteHeader(gateway.status)
	}))
	server.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			gateway.mu.Lock()
			defer gateway.mu.Unlock()
			gateway.connections++
		}
	}
	server.Start()
	t.Cleanup(server.Close)
	return gateway, server.URL
}

func TestCheckHealthAsksTheHealthEndpointOverANewConnection(t *testing.T) {
	gateway, url := startProbedGateway(t, http.StatusOK)
	client := NewGatewayClient()

	require.NoError(t, client.CheckHealth(context.Background(), url))
	require.NoError(t, client.CheckHealth(context.Background(), url))

	gateway.mu.Lock()
	defer gateway.mu.Unlock()
	assert.Equal(t, []string{"GET /health", "GET /health"}, gateway.requests)
	assert.Equal(t, 2, gateway.connections)
}

func TestCheckHealthFailsOnAnyOtherAnswer(t *testing.T) {
	for _, status := range []int{http.StatusUnauthorized, http.StatusNotFound, http.StatusBadGateway} {
		_, url := startProbedGateway(t, status)
		assert.Error(t, NewGatewayClient().CheckHealth(context.Background(), url), "status %d", status)
	}
}

func TestCheckHealthFailsWithoutAnAnswer(t *testing.T) {
	_, url := startProbedGateway(t, http.StatusOK)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	assert.Error(t, NewGatewayClient().CheckHealth(ctx, url), "cancelled")

	server := httptest.NewServer(http.NotFoundHandler())
	server.Close()
	assert.Error(t, NewGatewayClient().CheckHealth(context.Background(), server.URL), "refused")
}
