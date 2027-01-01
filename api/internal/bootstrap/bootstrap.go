package bootstrap

import (
	"context"
	// The production image has no time zone data.
	_ "time/tzdata"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/publicurl"
	"github.com/spf13/viper"
)

func configure() {
	viper.AutomaticEnv()
	viper.SetDefault("PROJECT_BUILDER_DESCRIPTION_MAX_LENGTH", 10000)
	viper.SetDefault("WEBSOCKET_WRITE_DEADLINE", "10s")
	viper.SetDefault("MERGE_POLL_INTERVAL", constants.DefaultMergePollInterval)
}

// Run boots the application and serves until ctx is cancelled.
func Run(ctx context.Context) error {
	configure()

	if _, err := publicurl.Load(); err != nil {
		return err
	}

	app, err := issue.New()
	if err != nil {
		return err
	}

	if err := injector.GetSkillService().SyncBuiltins(ctx); err != nil {
		return err
	}

	injector.GetIssueService().StartIdempotencyCleanup(ctx)

	go injector.GetHeartbeatSweep().Start(ctx)
	go injector.GetMergePoller().Start(ctx)
	go injector.GetScheduler().Start(ctx)
	go injector.GetGatewayHealth().Start(ctx)
	go injector.GetFleetNotifier().Start(ctx)
	go injector.GetRunListNotifier().Start(ctx)
	go injector.GetJobScheduler().Start(ctx)

	err = app.Start(ctx)
	injector.GetApiKeyService().Shutdown()
	return err
}
