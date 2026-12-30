package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/google/uuid"
	"github.com/rs/zerolog/log"
)

type WebhookEvent struct {
	IdRun       int64  `json:"idRun"`
	IdProject   int64  `json:"idProject"`
	IdIssue     *int64 `json:"idIssue,omitempty"`
	IdUserAgent int64  `json:"idUserAgent"`
	Event       string `json:"event"`
	Payload     any    `json:"payload"`
	Sequence    int64  `json:"-"`
}

const healthTimeout = 3 * time.Second

type GatewayClient struct {
	httpClient *http.Client
	// healthClient opens a new connection for every probe and shares none with the deliveries.
	healthClient *http.Client
}

func NewGatewayClient() *GatewayClient {
	healthTransport := http.DefaultTransport.(*http.Transport).Clone()
	healthTransport.DisableKeepAlives = true
	return &GatewayClient{
		httpClient:   &http.Client{Timeout: 30 * time.Second},
		healthClient: &http.Client{Timeout: healthTimeout, Transport: healthTransport},
	}
}

// CheckHealth returns an error unless the gateway answers with a 2xx status.
func (c *GatewayClient) CheckHealth(ctx context.Context, gatewayUrl string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, gatewayUrl+"/health", nil)
	if err != nil {
		return fmt.Errorf("creating health request: %w", err)
	}
	resp, err := c.healthClient.Do(req)
	if err != nil {
		return fmt.Errorf("checking gateway health: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("gateway health returned status %d", resp.StatusCode)
	}
	return nil
}

func (c *GatewayClient) DeliverEvent(ctx context.Context, gateway *model.AgentGateway, event WebhookEvent, backoffs []time.Duration) error {
	eventId := uuid.New().String()
	return retryWithBackoff(ctx, func() error {
		return c.sendEvent(ctx, gateway, eventId, event)
	}, backoffs)
}

func (c *GatewayClient) sendEvent(ctx context.Context, gateway *model.AgentGateway, eventId string, event WebhookEvent) error {
	body, err := json.Marshal(event)
	if err != nil {
		return fmt.Errorf("marshalling event: %w", err)
	}

	ts := time.Now().Unix()
	signature := SignPayload(gateway.WebhookSecret, ts, body)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, gateway.GatewayUrl+"/event", bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("creating request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Tracker-Signature", signature)
	req.Header.Set("X-Tracker-Event-Id", eventId)
	req.Header.Set("X-Tracker-Sequence", fmt.Sprintf("%d", event.Sequence))
	req.Header.Set("X-Tracker-Event-Type", event.Event)

	log.Info().Msgf("Sending event to gateway: method=%s url=%s event=%s idRun=%d", req.Method, req.URL, event.Event, event.IdRun)
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("sending event: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("gateway returned status %d", resp.StatusCode)
	}
	return nil
}
