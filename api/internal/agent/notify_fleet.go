package agent

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"slices"
	"sync"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
	"github.com/rs/zerolog/log"
)

const (
	fleetTickInterval = time.Second
	// fleetTickShare limits the ticks to one part in fleetTickShare of the time.
	fleetTickShare = 4
)

type fleetLoader interface {
	LoadForViewers(ctx context.Context, viewers []model.RunViewer) ([][]*model.AgentFleetItem, error)
}

type visibleProjectLoader interface {
	LoadVisibleProjectIdsByUsers(ctx context.Context, idsUser []int64) (map[int64][]int64, error)
}

type connectedNotifier interface {
	notify.INotifier
	ConnectedUserIds() []int64
}

type fleetDigest map[int64][sha256.Size]byte

type FleetNotifier struct {
	fleet    fleetLoader
	projects visibleProjectLoader
	notifier connectedNotifier

	mu sync.Mutex
	// sent holds what each user was sent last. A user without an entry gets the whole fleet.
	sent map[int64]fleetDigest
}

func NewFleetNotifier(fleet fleetLoader, projects visibleProjectLoader, notifier connectedNotifier) *FleetNotifier {
	return &FleetNotifier{fleet: fleet, projects: projects, notifier: notifier, sent: map[int64]fleetDigest{}}
}

func (n *FleetNotifier) Start(ctx context.Context) {
	timer := time.NewTimer(fleetTickInterval)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			start := time.Now()
			if err := n.TickOnce(ctx); err != nil {
				log.Error().Err(err).Msg("fleet notifier: tick error")
			}
			took := time.Since(start)
			wait := max(fleetTickInterval, took*fleetTickShare) - took
			if took+wait > fleetTickInterval {
				log.Warn().Dur("took", took).Dur("wait", wait).Msg("fleet notifier: slow tick, changes arrive late")
			}
			timer.Reset(wait)
		}
	}
}

func (n *FleetNotifier) TickOnce(ctx context.Context) error {
	idsUser := n.notifier.ConnectedUserIds()
	n.forgetOthers(idsUser)
	if len(idsUser) == 0 {
		return nil
	}
	idsProject, err := n.projects.LoadVisibleProjectIdsByUsers(ctx, idsUser)
	if err != nil {
		return err
	}
	viewers := make([]model.RunViewer, len(idsUser))
	for i, idUser := range idsUser {
		viewers[i] = model.RunViewer{IdUser: idUser, IdsProject: idsProject[idUser]}
	}
	fleets, err := n.fleet.LoadForViewers(ctx, viewers)
	if err != nil {
		return err
	}
	for i, idUser := range idsUser {
		digest, err := digestFleet(fleets[i])
		if err != nil {
			return err
		}
		payload := n.replaceSent(idUser, fleets[i], digest)
		if !payload.IsFull && len(payload.Agents) == 0 && len(payload.IdsRemoved) == 0 {
			continue
		}
		n.notifier.Send(&notify.Notice{
			IdUser:  idUser,
			Subject: notify.SubjectAgentFleet,
			Action:  notify.ActionUpdate,
			Payload: payload,
		})
	}
	return nil
}

func (n *FleetNotifier) Forget(idUser int64) {
	n.mu.Lock()
	defer n.mu.Unlock()
	delete(n.sent, idUser)
}

func (n *FleetNotifier) forgetOthers(idsUser []int64) {
	n.mu.Lock()
	defer n.mu.Unlock()
	for idUser := range n.sent {
		if !slices.Contains(idsUser, idUser) {
			delete(n.sent, idUser)
		}
	}
}

func (n *FleetNotifier) replaceSent(idUser int64, fleet []*model.AgentFleetItem, digest fleetDigest) model.AgentFleetNotice {
	n.mu.Lock()
	previous, isKnown := n.sent[idUser]
	n.sent[idUser] = digest
	n.mu.Unlock()

	if !isKnown {
		return model.AgentFleetNotice{IsFull: true, Agents: fleet, IdsRemoved: []int64{}}
	}
	notice := model.AgentFleetNotice{Agents: []*model.AgentFleetItem{}, IdsRemoved: []int64{}}
	for _, item := range fleet {
		if hash, isSent := previous[item.IdUserAgent]; !isSent || hash != digest[item.IdUserAgent] {
			notice.Agents = append(notice.Agents, item)
		}
	}
	for idAgent := range previous {
		if _, isPresent := digest[idAgent]; !isPresent {
			notice.IdsRemoved = append(notice.IdsRemoved, idAgent)
		}
	}
	slices.Sort(notice.IdsRemoved)
	return notice
}

func digestFleet(fleet []*model.AgentFleetItem) (fleetDigest, error) {
	digest := make(fleetDigest, len(fleet))
	for _, item := range fleet {
		encoded, err := json.Marshal(item)
		if err != nil {
			return nil, fmt.Errorf("encoding fleet item: %w", err)
		}
		digest[item.IdUserAgent] = sha256.Sum256(encoded)
	}
	return digest, nil
}
