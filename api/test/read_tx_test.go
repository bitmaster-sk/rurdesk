package test

import (
	"context"
	"errors"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRunInReadTx_RejectsWrites(t *testing.T) {
	app := Setup(t)
	ctx := context.Background()

	err := extctx.RunInReadTx(ctx, app.Pool, func(txCtx context.Context) error {
		_, err := extctx.GetDb(txCtx, app.Pool).Exec(txCtx, "INSERT INTO users.team (name) VALUES ('read-tx-probe')")
		return err
	})

	var pgErr *pgconn.PgError
	require.ErrorAs(t, err, &pgErr)
	assert.Equal(t, "25006", pgErr.Code, "read_only_sql_transaction")

	var count int
	require.NoError(t, app.Pool.QueryRow(ctx, "SELECT count(*) FROM users.team WHERE name = 'read-tx-probe'").Scan(&count))
	assert.Zero(t, count)
}

func TestRunInReadTx_Reads(t *testing.T) {
	app := Setup(t)

	var one int
	err := extctx.RunInReadTx(context.Background(), app.Pool, func(txCtx context.Context) error {
		require.True(t, extctx.HasTx(txCtx))
		return extctx.GetDb(txCtx, app.Pool).QueryRow(txCtx, "SELECT 1").Scan(&one)
	})

	require.NoError(t, err)
	assert.Equal(t, 1, one)
}

func TestRunInReadTx_ReturnsTheErrorOfFn(t *testing.T) {
	app := Setup(t)

	wanted := errors.New("read failed")
	err := extctx.RunInReadTx(context.Background(), app.Pool, func(context.Context) error {
		return wanted
	})

	require.ErrorIs(t, err, wanted)
}
