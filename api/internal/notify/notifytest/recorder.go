package notifytest

import (
	"sync"

	"github.com/bitmaster-sk/rurdesk/api/internal/notify"
)

var _ notify.INotifier = (*Recorder)(nil)

type Recorder struct {
	mu      sync.Mutex
	notices []*notify.Notice
	idsUser []int64
}

func (r *Recorder) Connect(idsUser ...int64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.idsUser = idsUser
}

func (r *Recorder) ConnectedUserIds() []int64 {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]int64(nil), r.idsUser...)
}

func (r *Recorder) Send(notice *notify.Notice) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.notices = append(r.notices, notice)
}

func (r *Recorder) Notices() []*notify.Notice {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]*notify.Notice(nil), r.notices...)
}

func (r *Recorder) Drain() []*notify.Notice {
	r.mu.Lock()
	defer r.mu.Unlock()
	drained := r.notices
	r.notices = nil
	return drained
}
