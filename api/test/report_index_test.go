package test

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
)

func TestReportIndexes_ExistAndAreValid(t *testing.T) {
	app := Setup(t)
	rows, err := app.Pool.Query(context.Background(), `
		SELECT pg_get_indexdef(indexrelid) FROM pg_index
		WHERE indisvalid AND indexrelid::regclass::text IN ('issues.idx_issue_closed_at', 'issues.idx_issue_project', 'issues.idx_track_issue', 'issues.idx_track_start_at')
		ORDER BY indexrelid::regclass::text`)
	require.NoError(t, err)
	indexes, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(t, err)
	require.Equal(t, []string{
		"CREATE INDEX idx_issue_closed_at ON issues.issue USING btree (closed_at)",
		"CREATE INDEX idx_issue_project ON issues.issue USING btree (id_project)",
		"CREATE INDEX idx_track_issue ON issues.track USING btree (id_issue)",
		"CREATE INDEX idx_track_start_at ON issues.track USING btree (start_at)",
	}, indexes)
}
