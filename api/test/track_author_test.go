package test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

func Test_GetTracks_ReturnsAuthorOutsideProject(t *testing.T) {
	app := Setup(t)
	adminToken := Token(t, app)
	authorToken := createUserAsAdmin(t, app, adminToken,
		`{"name":"Track Author","email":"track-author@test.sk","password":"kreslo"}`)
	idAuthor := idOfUser(t, app, adminToken, "track-author@test.sk")
	idProject := createProject(t, app, adminToken, "track-author-project")
	memberUrl := fmt.Sprintf("/api/private/project/%d/member/user", idProject)

	res := Request(t, app, "POST", memberUrl,
		fmt.Sprintf(`{"idUser":%d,"role":"member"}`, idAuthor), adminToken)
	require.Equal(t, http.StatusOK, res.StatusCode, readBody(t, res))

	res = Request(t, app, "POST", fmt.Sprintf("/api/private/project/%d/issue", idProject),
		`{"title":"Track author issue","description":"Issue for the track author test."}`, adminToken)
	require.Equal(t, http.StatusOK, res.StatusCode)
	var createdIssue model.Issue
	require.NoError(t, json.NewDecoder(res.Body).Decode(&createdIssue))

	res = Request(t, app, "POST", "/api/private/track",
		fmt.Sprintf(`{"idIssue":%d,"tracked":3600}`, createdIssue.IdIssue), authorToken)
	require.Equal(t, http.StatusOK, res.StatusCode)

	res = Request(t, app, "DELETE", fmt.Sprintf("%s/%d", memberUrl, idAuthor), "", adminToken)
	require.Equal(t, http.StatusOK, res.StatusCode, readBody(t, res))

	loadTrack := func() *model.Track {
		res := Request(t, app, "GET",
			fmt.Sprintf("/api/private/track?idIssue=%d", createdIssue.IdIssue), "", adminToken)
		require.Equal(t, http.StatusOK, res.StatusCode)
		body := readBody(t, res)
		require.NotContains(t, body, "track-author@test.sk")
		var tracks []*model.Track
		require.NoError(t, json.Unmarshal([]byte(body), &tracks))
		require.Len(t, tracks, 1)
		return tracks[0]
	}

	track := loadTrack()
	require.NotNil(t, track.Author)
	require.Equal(t, idAuthor, track.Author.IdUser)
	require.Equal(t, "Track Author", track.Author.Name)
	require.NotEmpty(t, track.Author.ColorAvatarBg)
	require.True(t, track.Author.IsActive)

	res = Request(t, app, "PATCH", fmt.Sprintf("/api/private/track/%d", track.IdTrack),
		`{"tracked":1800}`, adminToken)
	require.Equal(t, http.StatusOK, res.StatusCode, readBody(t, res))

	res = Request(t, app, "PATCH", fmt.Sprintf("/api/private/admin/user/%d", idAuthor),
		`{"isActive":false}`, adminToken)
	require.Equal(t, http.StatusOK, res.StatusCode, readBody(t, res))
	require.False(t, loadTrack().Author.IsActive)
}
