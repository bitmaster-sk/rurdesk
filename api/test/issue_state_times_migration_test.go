package test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"
)

const (
	migrationBeforeIssueStateTimes = 20261230120000
	migrationIssueStateTimes       = 20261231120000
)

func TestIssueStateTimesMigration_TakesTimesFromHistory(t *testing.T) {
	p := newStateTimesProject(t, "state-times-migration")
	ctx := context.Background()
	idDeleted := p.createState("Deleted", false, false)
	_, err := p.app.Pool.Exec(ctx, `DELETE FROM issues.state WHERE id_state = $1`, idDeleted)
	require.NoError(t, err)

	day := func(d int) *time.Time {
		at := time.Date(2026, 2, d, 10, 0, 0, 0, time.UTC)
		return &at
	}
	type move struct {
		from, to *int64
		at       *time.Time
	}
	start, middle, middle2, final, final2, deleted := &p.start, &p.middle, &p.middle2, &p.final, &p.final2, &idDeleted
	cases := []struct {
		name                string
		state               *int64
		history             []move
		startedAt, closedAt *time.Time
		idIssue             int64
	}{
		{name: "start, middle, final", state: final,
			history:   []move{{start, middle, day(2)}, {middle, middle2, day(3)}, {middle2, final, day(5)}},
			startedAt: day(2), closedAt: day(5)},
		{name: "no state, middle, final, final", state: final2,
			history:   []move{{nil, middle, day(2)}, {middle, final, day(3)}, {final, final2, day(4)}},
			startedAt: day(2), closedAt: day(3)},
		{name: "no state, final", state: final,
			history: []move{{nil, final, day(3)}}, closedAt: day(3)},
		{name: "history starts in a middle state", state: final,
			history: []move{{middle, middle2, day(2)}, {middle2, final, day(5)}}, closedAt: day(5)},
		{name: "history starts in a final state", state: final2,
			history: []move{{final, final2, day(2)}}},
		{name: "reopened and closed again", state: final,
			history:   []move{{start, middle, day(2)}, {middle, final, day(3)}, {final, middle, day(4)}, {middle, final, day(6)}},
			startedAt: day(2), closedAt: day(6)},
		{name: "a missing entry between two closings", state: final2,
			history: []move{{start, final, day(2)}, {middle, final2, day(6)}}, closedAt: day(6)},
		{name: "closed from a deleted state", state: final,
			history: []move{{deleted, final, day(3)}}},
		{name: "reopened", state: middle,
			history:   []move{{start, middle, day(2)}, {middle, final, day(3)}, {final, middle, day(4)}},
			startedAt: day(2)},
		{name: "last entry leads to an open state", state: final,
			history: []move{{start, final, day(2)}, {final, start, day(3)}}},
		{name: "last entry leads to a deleted state", state: final,
			history: []move{{start, final, day(2)}, {final, deleted, day(3)}}},
		{name: "closed without a history", state: final},
		{name: "open without a history", state: start},
	}
	for i := range cases {
		p.createIssue(cases[i].state)
		cases[i].idIssue = p.idIssue
	}

	db := openGooseDB(t)
	require.NoError(t, goose.DownTo(db, ".", migrationBeforeIssueStateTimes))
	t.Cleanup(func() { require.NoError(t, goose.Up(db, ".")) })
	_, err = p.app.Pool.Exec(ctx, `DELETE FROM issues.issue_history WHERE field = 'state'`)
	require.NoError(t, err)
	value := func(idState *int64) string {
		encoded, err := json.Marshal(idState)
		require.NoError(t, err)
		return string(encoded)
	}
	for _, tc := range cases {
		for _, m := range tc.history {
			_, err := p.app.Pool.Exec(ctx, `
				INSERT INTO issues.issue_history (id_issue, id_change, field, old_value, new_value, source, create_at)
				VALUES ($1, gen_random_uuid(), 'state', $2, $3, 'system', $4)`, tc.idIssue, value(m.from), value(m.to), m.at)
			require.NoError(t, err)
		}
	}
	loadUpdatedAt := func() map[int64]time.Time {
		updatedAt := map[int64]time.Time{}
		for _, tc := range cases {
			var at time.Time
			require.NoError(t, p.app.Pool.QueryRow(ctx, `SELECT update_at FROM issues.issue WHERE id_issue = $1`, tc.idIssue).Scan(&at))
			updatedAt[tc.idIssue] = at
		}
		return updatedAt
	}
	updatedAt := loadUpdatedAt()

	require.NoError(t, goose.UpTo(db, ".", migrationIssueStateTimes))

	for _, tc := range cases {
		p.idIssue = tc.idIssue
		startedAt, closedAt := p.times()
		require.Equal(t, tc.startedAt, startedAt, "%s: started_at", tc.name)
		require.Equal(t, tc.closedAt, closedAt, "%s: closed_at", tc.name)
	}
	require.Equal(t, updatedAt, loadUpdatedAt())
}
