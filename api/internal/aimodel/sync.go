package aimodel

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// SyncResult counts the models whose values the sync added or changed.
type SyncResult struct {
	Added   int
	Changed int
}

// Sync writes the snapshot in one statement; rows newer than at stay as they are.
func Sync(ctx context.Context, pool *pgxpool.Pool, snapshot Snapshot, at time.Time) (SyncResult, error) {
	var result SyncResult
	rows, err := json.Marshal(snapshot.Models)
	if err != nil {
		return result, fmt.Errorf("encoding the model snapshot: %w", err)
	}
	err = pool.QueryRow(ctx, `
		WITH incoming AS (
			SELECT name, is_thinking, efforts
			FROM jsonb_to_recordset($1::jsonb) AS snapshot (name text, is_thinking boolean, efforts text[])
		), written AS (
			INSERT INTO agent.ai_model (name, is_thinking, efforts, updated_at)
			SELECT name, is_thinking, efforts, $2 FROM incoming
			ON CONFLICT (name) DO UPDATE
			SET is_thinking = EXCLUDED.is_thinking, efforts = EXCLUDED.efforts, updated_at = EXCLUDED.updated_at
			WHERE agent.ai_model.updated_at < EXCLUDED.updated_at
			RETURNING name, is_thinking, efforts
		)
		SELECT count(*) FILTER (WHERE previous.name IS NULL),
		       count(*) FILTER (WHERE previous.name IS NOT NULL
		                          AND (previous.is_thinking <> written.is_thinking
		                               OR previous.efforts IS DISTINCT FROM written.efforts))
		FROM written
		LEFT JOIN agent.ai_model previous ON previous.name = written.name`,
		string(rows), at,
	).Scan(&result.Added, &result.Changed)
	if err != nil {
		return result, fmt.Errorf("writing the model snapshot: %w", err)
	}
	return result, nil
}
