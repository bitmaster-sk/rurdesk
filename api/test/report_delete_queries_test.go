package test

import (
	"context"
	"errors"
	"sync/atomic"

	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var errKeepReport = errors.New("roll back the delete")

type queryCounter struct {
	count atomic.Int64
}

func (c *queryCounter) TraceQueryStart(ctx context.Context, _ *pgx.Conn, _ pgx.TraceQueryStartData) context.Context {
	c.count.Add(1)
	return ctx
}

func (c *queryCounter) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

// deleteConversations deletes the conversations about the report, rolls back and returns them with
// the number of queries it took.
func (s *AgentConversationDispatchSuite) deleteConversations(report *model.Report) ([]*model.DeletedAgentConversation, int64) {
	s.T().Helper()
	ctx := context.Background()
	counter := &queryCounter{}
	config := s.App.Pool.Config()
	config.ConnConfig.Tracer = counter
	pool, err := pgxpool.NewWithConfig(ctx, config)
	s.Require().NoError(err)
	defer pool.Close()

	var deleted []*model.DeletedAgentConversation
	err = extctx.RunInTx(ctx, pool, func(ctx context.Context) error {
		var err error
		if deleted, err = repository.NewAgentConversationRepository(pool, nil).DeleteConversationsOfReport(ctx, report.IdReport); err != nil {
			return err
		}
		return errKeepReport
	})
	s.Require().ErrorIs(err, errKeepReport)
	return deleted, counter.count.Load()
}

func (s *AgentConversationDispatchSuite) TestReportDeleted_QueriesDoNotGrowWithTheConversations() {
	report := s.newReport(s.OwnerToken, s.P1, "Weekly", true)
	mine := s.newReportChat(s.OwnerToken, report)
	event := s.startReportTurn(mine, "a report please")
	_, queriesOfOne := s.deleteConversations(report)

	theirs := s.newReportChat(s.Token, report)
	deleted, queriesOfTwo := s.deleteConversations(report)

	s.Equal(queriesOfOne, queriesOfTwo)
	s.Require().Len(deleted, 2)
	s.Equal(mine.IdConversation, deleted[0].IdConversation)
	s.Equal(s.Owner.IdUser, deleted[0].IdUser)
	s.Require().NotNil(deleted[0].Run)
	s.Equal(event.IdRun, deleted[0].Run.IdRun)
	s.Equal(theirs.IdConversation, deleted[1].IdConversation)
	s.Nil(deleted[1].Run, "a conversation without a message has no run")
}
