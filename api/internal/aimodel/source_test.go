package aimodel

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestReadSource(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api.json" {
			http.Error(w, "down", http.StatusBadGateway)
			return
		}
		_, _ = w.Write([]byte("from http"))
	}))
	defer server.Close()
	file := filepath.Join(t.TempDir(), "api.json")
	require.NoError(t, os.WriteFile(file, []byte("from file"), 0o600))

	body, err := ReadSource(t.Context(), server.URL+"/api.json")
	require.NoError(t, err)
	assert.Equal(t, "from http", string(body))

	body, err = ReadSource(t.Context(), file)
	require.NoError(t, err)
	assert.Equal(t, "from file", string(body))

	_, err = ReadSource(t.Context(), server.URL+"/missing")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "502")

	_, err = ReadSource(t.Context(), filepath.Join(t.TempDir(), "missing.json"))
	assert.Error(t, err)
}
