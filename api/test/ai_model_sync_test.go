package test

import (
	"context"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/aimodel"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/suite"
)

type AiModelSyncSuite struct {
	suite.Suite
	pool *pgxpool.Pool
}

func TestAiModelSyncSuite(t *testing.T) {
	suite.Run(t, new(AiModelSyncSuite))
}

func (s *AiModelSyncSuite) SetupSuite() {
	s.pool = Setup(s.T()).Pool
}

func (s *AiModelSyncSuite) SetupTest() {
	_, err := s.pool.Exec(context.Background(), `DELETE FROM agent.ai_model WHERE name LIKE 'synctest-%'`)
	s.Require().NoError(err)
}

func (s *AiModelSyncSuite) TearDownSuite() {
	s.SetupTest()
}

type aiModelRow struct {
	IsThinking bool
	Efforts    []string
	UpdatedAt  time.Time
}

func (s *AiModelSyncSuite) row(name string) aiModelRow {
	s.T().Helper()
	var row aiModelRow
	s.Require().NoError(s.pool.QueryRow(context.Background(),
		`SELECT is_thinking, efforts, updated_at FROM agent.ai_model WHERE name = $1`, name,
	).Scan(&row.IsThinking, &row.Efforts, &row.UpdatedAt))
	return row
}

func (s *AiModelSyncSuite) sync(at time.Time, models ...aimodel.Model) aimodel.SyncResult {
	s.T().Helper()
	result, err := aimodel.Sync(context.Background(), s.pool, aimodel.Snapshot{Models: models}, at)
	s.Require().NoError(err)
	return result
}

func (s *AiModelSyncSuite) TestSyncAddsAndChangesModels() {
	first := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	result := s.sync(first,
		aimodel.Model{Name: "synctest-a", IsThinking: true, Efforts: []string{"low", "high"}},
		aimodel.Model{Name: "synctest-b", IsThinking: true, Efforts: []string{}},
		aimodel.Model{Name: "synctest-c"},
	)
	s.Equal(aimodel.SyncResult{Added: 3}, result)
	s.Equal([]string{"low", "high"}, s.row("synctest-a").Efforts)
	s.NotNil(s.row("synctest-b").Efforts)
	s.Empty(s.row("synctest-b").Efforts)
	s.Nil(s.row("synctest-c").Efforts)

	second := first.Add(time.Hour)
	result = s.sync(second,
		aimodel.Model{Name: "synctest-a", IsThinking: true, Efforts: []string{"low", "high"}},
		aimodel.Model{Name: "synctest-b", IsThinking: true},
	)
	s.Equal(aimodel.SyncResult{Changed: 1}, result, "only the values count as a change")
	s.True(second.Equal(s.row("synctest-a").UpdatedAt), "an unchanged model is still confirmed as of now")
	s.Nil(s.row("synctest-b").Efforts)
	s.True(first.Equal(s.row("synctest-c").UpdatedAt), "a model gone from the catalog stays")
}

func (s *AiModelSyncSuite) TestAnOlderSnapshotNeverOverwritesANewerOne() {
	synced := time.Date(2026, 12, 2, 0, 0, 0, 0, time.UTC)
	s.sync(synced, aimodel.Model{Name: "synctest-a", IsThinking: true, Efforts: []string{"max"}})

	older := aimodel.Snapshot{Models: []aimodel.Model{{Name: "synctest-a"}, {Name: "synctest-new", IsThinking: true, Efforts: []string{"low"}}}}
	s.Equal(aimodel.SyncResult{Added: 1}, s.sync(synced.Add(-time.Hour), older.Models...))
	s.Equal([]string{"max"}, s.row("synctest-a").Efforts)

	migration, err := older.Migration(synced.Add(-time.Hour))
	s.Require().NoError(err)
	_, err = s.pool.Exec(context.Background(), migration)
	s.Require().NoError(err)
	s.Equal([]string{"max"}, s.row("synctest-a").Efforts, "nor does a migration deployed later")

	migration, err = older.Migration(synced.Add(time.Hour))
	s.Require().NoError(err)
	_, err = s.pool.Exec(context.Background(), migration)
	s.Require().NoError(err)
	s.False(s.row("synctest-a").IsThinking)
	s.Equal([]string{"low"}, s.row("synctest-new").Efforts)
}

func (s *AiModelSyncSuite) TestShippedSnapshotKnowsTheEfforts() {
	s.Equal([]string{"low", "high", "max"}, s.row("glm-5.3").Efforts)
	s.Nil(s.row("claude-haiku-4-5").Efforts)
	s.Empty(s.row("kimi-k2.7-code").Efforts)
	s.NotNil(s.row("kimi-k2.7-code").Efforts)
}
