package report

import (
	"errors"
	"fmt"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
)

var errTooManyBuckets = errors.New("too many time buckets")

// loadZone rejects the two names Go resolves to something else than an IANA zone.
func loadZone(name string) (*time.Location, error) {
	if name == "" || name == "Local" {
		return nil, fmt.Errorf("%q is not a time zone name", name)
	}
	return time.LoadLocation(name)
}

// startOfDay returns the first instant in UTC whose local date is the day or, when the zone
// skipped that day, the next one.
func startOfDay(day time.Time, zone *time.Location) time.Time {
	midnight := time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, time.UTC)
	// No zone is far enough from UTC for the day to have started already.
	at := midnight.Add(-30 * time.Hour)
	for {
		local := at.In(zone)
		_, offset := local.Zone()
		_, end := local.ZoneBounds()
		if !end.IsZero() && !end.After(at) {
			// On the last day of a leap year Go returns an end that has already passed.
			end = time.Date(at.Year()+1, time.January, 1, 0, 0, 0, 0, time.UTC)
		}
		start := midnight.Add(-time.Duration(offset) * time.Second)
		if start.Before(at) {
			start = at
		}
		if end.IsZero() || start.Before(end) {
			return start.UTC()
		}
		at = end.UTC()
	}
}

func dayOf(at time.Time, zone *time.Location) time.Time {
	local := at.In(zone)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
}

// timeAxis has one label for each bucket and one more bound, the end of the last bucket.
type timeAxis struct {
	labels []string
	bounds []time.Time
}

// buildTimeAxis covers both instants with whole buckets.
func buildTimeAxis(bucket string, from, to time.Time, zone *time.Location) (*timeAxis, error) {
	axis := &timeAxis{}
	day := firstBucketDay(bucket, dayOf(from, zone))
	start := startOfDay(day, zone)
	for !start.After(to) {
		next := nextBucketDay(bucket, day)
		end := startOfDay(next, zone)
		if end.After(start) {
			if len(axis.labels) == constants.ReportMaxBuckets {
				return nil, errTooManyBuckets
			}
			axis.labels = append(axis.labels, day.Format(time.DateOnly))
			axis.bounds = append(axis.bounds, start)
		}
		day, start = next, end
	}
	if len(axis.labels) > 0 {
		axis.bounds = append(axis.bounds, start)
	}
	return axis, nil
}

func firstBucketDay(bucket string, day time.Time) time.Time {
	switch bucket {
	case constants.ReportBucketWeek:
		return day.AddDate(0, 0, -(int(day.Weekday())+6)%7)
	case constants.ReportBucketMonth:
		return day.AddDate(0, 0, 1-day.Day())
	default:
		return day
	}
}

func nextBucketDay(bucket string, day time.Time) time.Time {
	switch bucket {
	case constants.ReportBucketWeek:
		return day.AddDate(0, 0, 7)
	case constants.ReportBucketMonth:
		return day.AddDate(0, 1, 0)
	default:
		return day.AddDate(0, 0, 1)
	}
}
