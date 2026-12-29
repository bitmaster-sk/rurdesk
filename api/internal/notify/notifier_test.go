package notify

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// addConn registers a fake connection (no websocket) for idUser with a buffered
// send channel so broadcast() can deliver without blocking.
func addConn(n *Notifier, idUser int64) *NotifyConnection {
	conn := &NotifyConnection{idUser: idUser, send: make(chan []byte, 1)}
	if n.conns[idUser] == nil {
		n.conns[idUser] = make(map[*NotifyConnection]bool)
	}
	n.conns[idUser][conn] = true
	return conn
}

// A notice carrying IdsUser must reach only the listed users — BroadcastIssueUpdate
// relies on this to keep issue payloads inside the project.
func TestBroadcast_IdsUserDeliversOnlyToListedUsers(t *testing.T) {
	n := &Notifier{conns: make(map[int64]map[*NotifyConnection]bool)}
	c1 := addConn(n, 1)
	c2 := addConn(n, 2)
	c3 := addConn(n, 3)

	n.broadcast(&Notice{
		IdsUser: []int64{1, 2},
		Subject: SubjectIssue,
		Action:  ActionUpdate,
	})

	assert.Len(t, c1.send, 1, "user 1 (listed) should receive")
	assert.Len(t, c2.send, 1, "user 2 (listed) should receive")
	assert.Empty(t, c3.send, "user 3 (not listed) must NOT receive")
}

// A targeted broadcast must never send on a channel Remove already closed — the
// old bare `conn.send <- b` panicked on a race-window close and killed the
// notifier goroutine for every user. trySend's closed-guard absorbs it.
func TestBroadcast_ClosedConnectionDoesNotPanic(t *testing.T) {
	n := &Notifier{conns: make(map[int64]map[*NotifyConnection]bool)}

	// A connection in the state Remove leaves behind: closed flag set and send
	// channel closed, but still referenced by a target snapshot.
	closedConn := &NotifyConnection{idUser: 1, send: make(chan []byte, 1), closed: true}
	close(closedConn.send)
	n.conns[1] = map[*NotifyConnection]bool{closedConn: true}

	assert.NotPanics(t, func() {
		n.broadcast(&Notice{IdsUser: []int64{1}, Subject: SubjectIssue, Action: ActionUpdate})
	})
}

// A slow client's full send buffer must not stall delivery for everyone else.
// The old IdsUser branch blocked on a full buffer; trySend drops instead.
func TestBroadcast_FullBufferDropsWithoutBlocking(t *testing.T) {
	n := &Notifier{conns: make(map[int64]map[*NotifyConnection]bool)}
	conn := addConn(n, 1) // send buffer capacity 1
	conn.send <- []byte("prefill")

	done := make(chan struct{})
	go func() {
		n.broadcast(&Notice{IdsUser: []int64{1}, Subject: SubjectIssue, Action: ActionUpdate})
		close(done)
	}()

	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("broadcast blocked on a full send buffer instead of dropping")
	}
	assert.Len(t, conn.send, 1, "the second message must be dropped, buffer stays at 1")
}

// Broadcasting concurrently with Add/Remove must not race on n.conns. The old
// IdsUser branch read the map without the lock — "concurrent map iteration and
// map write". Requires -race to catch a regression.
func TestBroadcast_ConcurrentAddRemoveNoRace(_ *testing.T) {
	n := &Notifier{conns: make(map[int64]map[*NotifyConnection]bool)}

	stop := make(chan struct{})
	var wg sync.WaitGroup

	wg.Add(1)
	go func() {
		defer wg.Done()
		for {
			select {
			case <-stop:
				return
			default:
				conn := &NotifyConnection{idUser: 1, send: make(chan []byte, 8)}
				n.Add(conn)
				n.Remove(conn)
			}
		}
	}()

	wg.Add(1)
	go func() {
		defer wg.Done()
		for i := 0; i < 5000; i++ {
			n.broadcast(&Notice{IdsUser: []int64{1}, Subject: SubjectIssue, Action: ActionUpdate})
		}
		close(stop)
	}()

	wg.Wait()
}

func TestDisconnect_ClosesEveryConnectionOfTheUser(t *testing.T) {
	n := &Notifier{conns: make(map[int64]map[*NotifyConnection]bool)}
	upgrader := websocket.Upgrader{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ws, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		idUser := int64(1)
		if r.URL.Query().Get("other") != "" {
			idUser = 2
		}
		conn := NewNotifyConnection(idUser, n, ws)
		n.Add(conn)
		<-conn.Close
	}))
	defer server.Close()

	wsURL := "ws" + strings.TrimPrefix(server.URL, "http")
	dial := func(query string) *websocket.Conn {
		client, _, err := websocket.DefaultDialer.Dial(wsURL+query, nil)
		require.NoError(t, err)
		t.Cleanup(func() { _ = client.Close() })
		return client
	}
	first := dial("")
	second := dial("")
	dial("?other=1")
	require.Eventually(t, func() bool {
		n.RLock()
		defer n.RUnlock()
		return len(n.conns[1]) == 2 && len(n.conns[2]) == 1
	}, 2*time.Second, 10*time.Millisecond)

	n.Disconnect(1)

	for _, client := range []*websocket.Conn{first, second} {
		_ = client.SetReadDeadline(time.Now().Add(2 * time.Second))
		_, _, err := client.ReadMessage()
		assert.Error(t, err)
	}
	n.RLock()
	assert.Empty(t, n.conns[1])
	assert.Len(t, n.conns[2], 1)
	n.RUnlock()
}

func TestConnectedUserIds_ListsEachUserWithAnOpenConnectionOnce(t *testing.T) {
	n := &Notifier{conns: make(map[int64]map[*NotifyConnection]bool)}
	connection := func(idUser int64) *NotifyConnection {
		return &NotifyConnection{idUser: idUser, send: make(chan []byte, 1)}
	}
	first, second, other := connection(1), connection(1), connection(2)
	assert.Empty(t, n.ConnectedUserIds())

	n.Add(first)
	n.Add(second)
	n.Add(other)
	assert.ElementsMatch(t, []int64{1, 2}, n.ConnectedUserIds())

	n.Remove(first)
	assert.ElementsMatch(t, []int64{1, 2}, n.ConnectedUserIds())
	n.Remove(second)
	assert.Equal(t, []int64{2}, n.ConnectedUserIds())
}

func TestConnectedUserIds_SkipsAConnectionThatClosedBeforeItWasAdded(t *testing.T) {
	n := &Notifier{conns: make(map[int64]map[*NotifyConnection]bool)}
	conn := &NotifyConnection{idUser: 1, send: make(chan []byte, 1)}

	n.Remove(conn)
	n.Add(conn)

	assert.Empty(t, n.ConnectedUserIds())
}

func TestSend_DeliversThroughListenLoop(t *testing.T) {
	n := NewNotifier()
	conn := &NotifyConnection{idUser: 1, send: make(chan []byte, 1)}
	n.Add(conn)

	n.Send(&Notice{IdUser: 1, Subject: SubjectIssue, Action: ActionUpdate})

	select {
	case b := <-conn.send:
		assert.Contains(t, string(b), `"subject":"issue"`)
	case <-time.After(2 * time.Second):
		t.Fatal("a sent notice never reached the connected user")
	}
}
