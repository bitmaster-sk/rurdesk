package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/aimodel"
	"github.com/jackc/pgx/v5/pgxpool"
)

func syncModels(ctx context.Context, args []string, out io.Writer) error {
	flags := flag.NewFlagSet("sync-models", flag.ContinueOnError)
	source := flags.String("source", aimodel.DefaultSource, "URL or file of the models.dev catalog")
	migrationDir := flags.String("migration", "", "write a migration into this directory instead of the database")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() > 0 {
		return fmt.Errorf("unexpected argument: %s", flags.Arg(0))
	}

	at := time.Now()
	body, err := aimodel.ReadSource(ctx, *source)
	if err != nil {
		return err
	}
	catalog, err := aimodel.ParseCatalog(body)
	if err != nil {
		return err
	}
	snapshot := catalog.Snapshot()
	if *migrationDir != "" {
		return writeSnapshotMigration(*migrationDir, snapshot, at, out)
	}

	pool, err := pgxpool.New(ctx, dbConnStr())
	if err != nil {
		return fmt.Errorf("connecting to database: %w", err)
	}
	defer pool.Close()
	result, err := aimodel.Sync(ctx, pool, snapshot, at)
	if err != nil {
		return err
	}
	for _, conflict := range snapshot.Conflicts {
		_, _ = fmt.Fprintf(out, "warning: providers list different efforts, stored as unknown: %s\n", conflict)
	}
	_, _ = fmt.Fprintf(out, "synced %d model(s): %d added, %d changed\n", len(snapshot.Models), result.Added, result.Changed)
	return nil
}

func writeSnapshotMigration(dir string, snapshot aimodel.Snapshot, at time.Time, out io.Writer) error {
	migration, err := snapshot.Migration(at)
	if err != nil {
		return err
	}
	path := filepath.Join(dir, aimodel.MigrationFileName(at))
	if err := os.WriteFile(path, []byte(migration), 0o644); err != nil {
		return fmt.Errorf("writing the migration: %w", err)
	}
	_, _ = fmt.Fprintf(out, "wrote %d model(s) to %s\n", len(snapshot.Models), path)
	return nil
}
