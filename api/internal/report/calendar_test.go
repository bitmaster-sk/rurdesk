package report

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func day(text string) time.Time {
	parsed, err := time.Parse(time.DateOnly, text)
	if err != nil {
		panic(err)
	}
	return parsed
}

func TestLoadZone(t *testing.T) {
	for _, name := range []string{"UTC", "Europe/Bratislava", "Asia/Calcutta", "Europe/Kiev", "America/Buenos_Aires"} {
		_, err := loadZone(name)
		require.NoError(t, err, name)
	}
	for _, name := range []string{"", "Local", "FOO5", "Mars/Base", "../etc/passwd"} {
		_, err := loadZone(name)
		require.Error(t, err, name)
	}
}

func TestStartOfDay(t *testing.T) {
	for _, tc := range []struct{ name, zone, day, want string }{
		{"winter", "Europe/Bratislava", "2026-01-10", "2026-01-09T23:00:00Z"},
		{"summer", "Europe/Bratislava", "2026-07-10", "2026-07-09T22:00:00Z"},
		{"clocks move forward during the day", "Europe/Bratislava", "2026-03-29", "2026-03-28T23:00:00Z"},
		{"day after", "Europe/Bratislava", "2026-03-30", "2026-03-29T22:00:00Z"},
		{"midnight is skipped", "America/Santiago", "2026-09-06", "2026-09-06T04:00:00Z"},
		{"day before", "America/Santiago", "2026-09-05", "2026-09-05T04:00:00Z"},
		{"midnight happens twice", "America/Havana", "2026-11-01", "2026-11-01T04:00:00Z"},
		{"the whole day is skipped", "Pacific/Apia", "2011-12-30", "2011-12-30T10:00:00Z"},
		{"after a leap year", "Europe/Bratislava", "2025-01-01", "2024-12-31T23:00:00Z"},
		{"after a leap year in the west", "America/New_York", "2041-01-01", "2041-01-01T05:00:00Z"},
		{"after a leap year in the east", "Europe/Bratislava", "2041-01-01", "2040-12-31T23:00:00Z"},
		{"after a leap year in the south", "America/Santiago", "2041-01-01", "2041-01-01T03:00:00Z"},
		{"far east", "Pacific/Kiritimati", "2026-01-10", "2026-01-09T10:00:00Z"},
		{"far west", "Etc/GMT+12", "2026-01-10", "2026-01-10T12:00:00Z"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			zone, err := loadZone(tc.zone)
			require.NoError(t, err)
			require.Equal(t, tc.want, startOfDay(day(tc.day), zone).Format(time.RFC3339))
		})
	}
}

func TestBuckets(t *testing.T) {
	zone, err := loadZone("America/Santiago")
	require.NoError(t, err)
	from, to := startOfDay(day("2026-09-05"), zone), startOfDay(day("2026-09-08"), zone).Add(-time.Microsecond)

	axis, err := buildTimeAxis("day", from, to, zone)
	require.NoError(t, err)
	require.Equal(t, []string{"2026-09-05", "2026-09-06", "2026-09-07"}, axis.labels)
	require.Len(t, axis.bounds, 4)
	require.Equal(t, 23*time.Hour, axis.bounds[2].Sub(axis.bounds[1]))

	axis, err = buildTimeAxis("week", from, to, zone)
	require.NoError(t, err)
	require.Equal(t, []string{"2026-08-31", "2026-09-07"}, axis.labels, "a week starts on Monday")

	axis, err = buildTimeAxis("month", from, startOfDay(day("2026-11-01"), zone), zone)
	require.NoError(t, err)
	require.Equal(t, []string{"2026-09-01", "2026-10-01", "2026-11-01"}, axis.labels)

	axis, err = buildTimeAxis("day", to, from, zone)
	require.NoError(t, err)
	require.Empty(t, axis.labels)

	apia, err := loadZone("Pacific/Apia")
	require.NoError(t, err)
	axis, err = buildTimeAxis("day", startOfDay(day("2011-12-29"), apia), startOfDay(day("2011-12-31"), apia), apia)
	require.NoError(t, err)
	require.Equal(t, []string{"2011-12-29", "2011-12-31"}, axis.labels, "a day that never happened has no bucket")
}

func TestBuckets_Limit(t *testing.T) {
	from := day("2026-01-01")
	axis, err := buildTimeAxis("day", from, from.AddDate(0, 0, 399), time.UTC)
	require.NoError(t, err)
	require.Len(t, axis.labels, 400)
	_, err = buildTimeAxis("day", from, from.AddDate(0, 0, 400), time.UTC)
	require.ErrorIs(t, err, errTooManyBuckets)
}
