package test

import (
	"encoding/json"
	"net/http"
	"slices"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestReportCatalog_RequiresLogin(t *testing.T) {
	app := Setup(t)
	res := Request(t, app, "GET", "/api/private/report/catalog", "", "")
	require.Equal(t, http.StatusUnauthorized, res.StatusCode)
}

func TestReportCatalog_DescribesTheQueryLanguage(t *testing.T) {
	app := Setup(t)
	res := Request(t, app, "GET", "/api/private/report/catalog", "", Token(t, app))
	body := readBody(t, res)
	require.Equal(t, http.StatusOK, res.StatusCode, body)

	type named struct {
		Name    string   `json:"name"`
		Buckets []string `json:"buckets"`
	}
	type measure struct {
		Op    string `json:"op"`
		Field string `json:"field"`
		Unit  string `json:"unit"`
	}
	var catalog struct {
		Version  int `json:"version"`
		Entities []struct {
			Name     string    `json:"name"`
			Fields   []named   `json:"fields"`
			Measures []measure `json:"measures"`
			Where    []struct {
				Key        string `json:"key"`
				Kind       string `json:"kind"`
				IsNullable bool   `json:"isNullable"`
			} `json:"where"`
		} `json:"entities"`
		Blocks []struct {
			Type      string `json:"type"`
			MinGroups int    `json:"minGroups"`
			MaxGroups int    `json:"maxGroups"`
			HasQuery  bool   `json:"hasQuery"`
		} `json:"blocks"`
		Controls []struct {
			Name    string              `json:"name"`
			Targets map[string][]string `json:"targets"`
		} `json:"controls"`
		Limits map[string]int `json:"limits"`
	}
	require.NoError(t, json.Unmarshal([]byte(body), &catalog))

	fields := map[string][]string{}
	keys := map[string][]string{}
	nullable := []string{}
	measures := map[string][]measure{}
	for _, entity := range catalog.Entities {
		for _, field := range entity.Fields {
			fields[entity.Name] = append(fields[entity.Name], field.Name)
			isTime := slices.Contains([]string{"createdAt", "updatedAt", "closedAt", "startAt"}, field.Name)
			require.Equal(t, isTime, len(field.Buckets) > 0, field.Name)
		}
		for _, where := range entity.Where {
			keys[entity.Name] = append(keys[entity.Name], where.Key)
			if where.IsNullable && entity.Name == "issue" {
				nullable = append(nullable, where.Key)
			}
		}
		measures[entity.Name] = entity.Measures
	}

	require.Equal(t, 1, catalog.Version)
	require.ElementsMatch(t, []string{"project", "state", "severity", "issueType", "assignee", "author", "tag", "sprint", "isOpen", "createdAt", "updatedAt", "closedAt"}, fields["issue"])
	require.ElementsMatch(t, []string{"project", "user", "issue", "startAt"}, fields["track"])
	issueKeys := []string{"projects", "states", "severities", "issueTypes", "tags", "sprints", "assignees", "authors", "isOpen", "createdAt", "updatedAt", "closedAt"}
	require.ElementsMatch(t, issueKeys, keys["issue"])
	require.ElementsMatch(t, append(issueKeys, "users", "startAt"), keys["track"])
	require.ElementsMatch(t, []string{"states", "severities", "issueTypes", "tags", "sprints", "assignees"}, nullable)
	require.ElementsMatch(t, []measure{
		{Op: "count"},
		{Op: "sum", Field: "estimated", Unit: "seconds"}, {Op: "avg", Field: "estimated", Unit: "seconds"},
		{Op: "sum", Field: "tracked", Unit: "seconds"}, {Op: "avg", Field: "tracked", Unit: "seconds"},
		{Op: "sum", Field: "points", Unit: "points"}, {Op: "avg", Field: "points", Unit: "points"},
		{Op: "avg", Field: "leadTime", Unit: "seconds"}, {Op: "median", Field: "leadTime", Unit: "seconds"}, {Op: "p85", Field: "leadTime", Unit: "seconds"},
		{Op: "avg", Field: "cycleTime", Unit: "seconds"}, {Op: "median", Field: "cycleTime", Unit: "seconds"}, {Op: "p85", Field: "cycleTime", Unit: "seconds"},
	}, measures["issue"])
	require.ElementsMatch(t, []measure{
		{Op: "count"}, {Op: "sum", Field: "tracked", Unit: "seconds"}, {Op: "avg", Field: "tracked", Unit: "seconds"},
	}, measures["track"])

	targets := map[string]map[string][]string{}
	for _, control := range catalog.Controls {
		targets[control.Name] = control.Targets
	}
	require.Len(t, targets, 7)
	require.ElementsMatch(t, []string{"createdAt", "updatedAt", "closedAt"}, targets["dateRange"]["issue"])
	require.ElementsMatch(t, []string{"createdAt", "updatedAt", "closedAt", "startAt"}, targets["dateRange"]["track"])
	require.ElementsMatch(t, []string{"assignee", "author"}, targets["users"]["issue"])
	require.ElementsMatch(t, []string{"assignee", "author", "user"}, targets["users"]["track"])
	require.Equal(t, []string{"severity"}, targets["severities"]["track"])
	require.Equal(t, []string{"project"}, targets["projects"]["issue"])

	groups := map[string][2]int{}
	for _, block := range catalog.Blocks {
		groups[block.Type] = [2]int{block.MinGroups, block.MaxGroups}
		require.Equal(t, block.Type != "text", block.HasQuery)
	}
	require.Equal(t, map[string][2]int{
		"number": {0, 0}, "pie": {1, 1}, "bar": {1, 2}, "line": {1, 2}, "table": {1, 2}, "text": {0, 0},
	}, groups)
	require.Equal(t, map[string]int{
		"filters": 8, "blocks": 24, "groups": 100, "defaultGroups": 20, "series": 12,
		"buckets": 400, "values": 100, "textLength": 500, "definitionBytes": 32768,
	}, catalog.Limits)
}
