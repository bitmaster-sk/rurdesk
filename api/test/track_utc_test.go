package test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"
)

type trackTimes struct {
	IdTrack int64  `json:"idTrack"`
	StartAt string `json:"startAt"`
	EndAt   string `json:"endAt"`
}

func TestTrack_TimesWithOffsetAreStoredInUtc(t *testing.T) {
	app := Setup(t)
	token := Token(t, app)
	idProject := createProject(t, app, token, "track-utc")
	created := createIssueWithTags(t, app, token, idProject, "track utc", nil)

	stored := func(idTrack int64) trackTimes {
		res := Request(t, app, "GET", fmt.Sprintf("/api/private/track?idIssue=%d", created.IdIssue), "", token)
		require.Equal(t, http.StatusOK, res.StatusCode)
		var tracks []trackTimes
		require.NoError(t, json.NewDecoder(res.Body).Decode(&tracks))
		for _, track := range tracks {
			if track.IdTrack == idTrack {
				return track
			}
		}
		t.Fatalf("track %d not found", idTrack)
		return trackTimes{}
	}
	send := func(method, url, body string) trackTimes {
		res := Request(t, app, method, url, body, token)
		raw := readBody(t, res)
		require.Equal(t, http.StatusOK, res.StatusCode, raw)
		var track trackTimes
		require.NoError(t, json.Unmarshal([]byte(raw), &track))
		return track
	}

	cases := []struct {
		name  string
		times string
	}{
		{"offset with tracked", `"tracked":3600,"startAt":"2026-12-10T00:30:00+02:00"`},
		{"offset without tracked", `"startAt":"2026-12-10T00:30:00+02:00","endAt":"2026-12-10T01:30:00+02:00"`},
		{"offset end with tracked", `"tracked":3600,"endAt":"2026-12-10T01:30:00+02:00"`},
		{"utc", `"tracked":3600,"startAt":"2026-12-09T22:30:00Z"`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			posted := send("POST", "/api/private/track", fmt.Sprintf(`{"idIssue":%d,%s}`, created.IdIssue, tc.times))
			got := stored(posted.IdTrack)
			require.Equal(t, "2026-12-09T22:30:00Z", got.StartAt, "POST")
			require.Equal(t, "2026-12-09T23:30:00Z", got.EndAt, "POST")

			plain := send("POST", "/api/private/track", fmt.Sprintf(`{"idIssue":%d,"tracked":60}`, created.IdIssue))
			send("PATCH", fmt.Sprintf("/api/private/track/%d", plain.IdTrack), "{"+tc.times+"}")
			got = stored(plain.IdTrack)
			require.Equal(t, "2026-12-09T22:30:00Z", got.StartAt, "PATCH")
			require.Equal(t, "2026-12-09T23:30:00Z", got.EndAt, "PATCH")
		})
	}
}
