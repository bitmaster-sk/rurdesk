package agent

import (
	"context"
	"sync"
	"time"

	"github.com/rs/zerolog/log"
)

const (
	gatewayHealthInterval = 30 * time.Second
	// gatewayOfflineFailures is how many probes in a row must fail before the gateway is offline.
	gatewayOfflineFailures = 3
)

type gatewayUrlLoader interface {
	LoadActiveUrls(ctx context.Context) (map[int64]string, error)
}

type gatewayHealthChecker interface {
	CheckHealth(ctx context.Context, gatewayUrl string) error
}

type gatewayOutage struct {
	gatewayUrl string
	failures   int
	since      time.Time
}

func (o gatewayOutage) isOffline() bool {
	return o.failures >= gatewayOfflineFailures
}

// GatewayHealth probes the gateways of the active agents and remembers which do not answer.
type GatewayHealth struct {
	gateways gatewayUrlLoader
	checker  gatewayHealthChecker
	now      func() time.Time

	mu sync.Mutex
	// outages holds, by agent, the gateways whose last probe failed.
	outages map[int64]gatewayOutage
}

func NewGatewayHealth(gateways gatewayUrlLoader, checker gatewayHealthChecker) *GatewayHealth {
	return &GatewayHealth{gateways: gateways, checker: checker, now: time.Now, outages: map[int64]gatewayOutage{}}
}

func (h *GatewayHealth) Start(ctx context.Context) {
	ticker := time.NewTicker(gatewayHealthInterval)
	defer ticker.Stop()
	for {
		if err := h.TickOnce(ctx); err != nil && ctx.Err() == nil {
			log.Error().Err(err).Msg("gateway health: tick error")
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// TickOnce probes every gateway once and returns when all probes are finished.
func (h *GatewayHealth) TickOnce(ctx context.Context) error {
	urls, err := h.gateways.LoadActiveUrls(ctx)
	if err != nil {
		return err
	}
	h.forgetOthers(urls)

	var probes sync.WaitGroup
	for idUserAgent, gatewayUrl := range urls {
		probes.Go(func() {
			startedAt := h.now()
			err := h.checker.CheckHealth(ctx, gatewayUrl)
			if err != nil && ctx.Err() != nil {
				return
			}
			h.record(idUserAgent, gatewayUrl, startedAt, err)
		})
	}
	probes.Wait()
	return nil
}

// OfflineSince returns the start of the outage of every agent whose gateway is offline.
func (h *GatewayHealth) OfflineSince() map[int64]time.Time {
	h.mu.Lock()
	defer h.mu.Unlock()
	since := map[int64]time.Time{}
	for idUserAgent, outage := range h.outages {
		if outage.isOffline() {
			since[idUserAgent] = outage.since
		}
	}
	return since
}

// forgetOthers drops the outages of removed gateways and of those with a changed URL.
func (h *GatewayHealth) forgetOthers(urls map[int64]string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for idUserAgent, outage := range h.outages {
		if urls[idUserAgent] != outage.gatewayUrl {
			delete(h.outages, idUserAgent)
		}
	}
}

func (h *GatewayHealth) record(idUserAgent int64, gatewayUrl string, startedAt time.Time, probeErr error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	outage := h.outages[idUserAgent]
	wasOffline := outage.isOffline()
	if probeErr == nil {
		delete(h.outages, idUserAgent)
		if wasOffline {
			log.Info().Int64("idUserAgent", idUserAgent).Time("since", outage.since).Msg("gateway health: gateway is back")
		}
		return
	}
	if outage.failures == 0 {
		outage = gatewayOutage{gatewayUrl: gatewayUrl, since: startedAt}
	}
	outage.failures++
	h.outages[idUserAgent] = outage
	if !wasOffline && outage.isOffline() {
		log.Warn().Err(probeErr).Int64("idUserAgent", idUserAgent).Time("since", outage.since).Msg("gateway health: gateway is offline")
	}
}
