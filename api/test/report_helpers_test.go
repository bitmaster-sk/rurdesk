package test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/issue"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

// reportSeed writes rows directly, so a test controls every value a report reads.
type reportSeed struct {
	t         *testing.T
	app       *issue.Application
	token     string
	idAdmin   int64
	idProject int64
}

type seedIssue struct {
	idProject  int64 // the project of the seed when zero
	title      string
	idState    int64
	idSeverity int64
	idType     int64
	idAssignee int64
	idAuthor   int64 // the admin when zero
	idSprint   int64
	idsTag     []int64
	createdAt  string
	updatedAt  string
	startedAt  string // empty when the task has no such time
	closedAt   string
	estimated  int64
	tracked    int64
	points     *int
	isSummary  bool
}

func newReportSeed(t *testing.T, name string) *reportSeed {
	app := Setup(t)
	token := Token(t, app)
	return &reportSeed{
		t: t, app: app, token: token,
		idAdmin:   idOfUser(t, app, token, "test@test.sk"),
		idProject: createProject(t, app, token, name),
	}
}

func (s *reportSeed) insert(query string, args ...any) int64 {
	s.t.Helper()
	var id int64
	require.NoError(s.t, s.app.Pool.QueryRow(context.Background(), query, args...).Scan(&id))
	return id
}

func (s *reportSeed) exec(query string, args ...any) {
	s.t.Helper()
	_, err := s.app.Pool.Exec(context.Background(), query, args...)
	require.NoError(s.t, err)
}

func (s *reportSeed) state(idProject int64, name string, isFinal bool) int64 {
	id := s.insert(`INSERT INTO issues.state (name, start, final, protected) VALUES ($1, false, $2, false) RETURNING id_state`, name, isFinal)
	s.exec(`INSERT INTO projects.project_issue_state (id_project, id_state, order_rank) VALUES ($1, $2, 99)`, idProject, id)
	return id
}

func (s *reportSeed) severity(idProject int64, title, color string) int64 {
	id := s.insert(`INSERT INTO issues.severity (title, color, protected) VALUES ($1, $2, false) RETURNING id_severity`, title, color)
	s.exec(`INSERT INTO projects.project_issue_severity (id_project, id_severity, order_rank) VALUES ($1, $2, 99)`, idProject, id)
	return id
}

func (s *reportSeed) issueType(idProject int64, name string) int64 {
	return s.insert(`INSERT INTO issues.issue_type (id_project, name, protected, order_rank) VALUES ($1, $2, false, 99) RETURNING id_issue_type`, idProject, name)
}

func (s *reportSeed) tag(idProject int64, name string) int64 {
	return s.insert(`INSERT INTO issues.tag (id_project, name, color, order_rank) VALUES ($1, $2, '#111111', 99) RETURNING id_tag`, idProject, name)
}

func (s *reportSeed) sprint(idProject int64, name string) int64 {
	return s.insert(`INSERT INTO issues.sprint (id_project, name, start_at, end_at, state) VALUES ($1, $2, now(), now() + interval '7 days', 'planned') RETURNING id_sprint`, idProject, name)
}

// user adds a person who cannot log in; enough to be an assignee or an author.
func (s *reportSeed) user(name string) int64 {
	return s.insert(`INSERT INTO users.user (name, email, color_avatar_bg) VALUES ($1, $2, '#111111') RETURNING id_user`,
		name, fmt.Sprintf("report-%d@test.sk", time.Now().UnixNano()))
}

func (s *reportSeed) issue(i seedIssue) int64 {
	s.t.Helper()
	if i.idProject == 0 {
		i.idProject = s.idProject
	}
	if i.idAuthor == 0 {
		i.idAuthor = s.idAdmin
	}
	if i.title == "" {
		i.title = "task"
	}
	id := s.insert(`
		INSERT INTO issues.issue (id_project, title, description, id_state, id_severity, id_issue_type, assigned_to, create_by, update_by,
			id_sprint, create_at, update_at, estimated, tracked, points, is_summary, started_at, closed_at)
		VALUES ($1, $2, '', NULLIF($3::bigint, 0), NULLIF($4::bigint, 0), NULLIF($5::bigint, 0), NULLIF($6::bigint, 0), $7, $7,
			NULLIF($8::bigint, 0), COALESCE(NULLIF($9::text, '')::timestamp, now() AT TIME ZONE 'utc'), COALESCE(NULLIF($10::text, '')::timestamp, now() AT TIME ZONE 'utc'), $11, $12, $13, $14,
			NULLIF($15::text, '')::timestamp, NULLIF($16::text, '')::timestamp)
		RETURNING id_issue`,
		i.idProject, i.title, i.idState, i.idSeverity, i.idType, i.idAssignee, i.idAuthor,
		i.idSprint, i.createdAt, i.updatedAt, i.estimated, i.tracked, i.points, i.isSummary, i.startedAt, i.closedAt)
	for _, idTag := range i.idsTag {
		s.exec(`INSERT INTO issues.issue_tag (id_issue, id_tag) VALUES ($1, $2)`, id, idTag)
	}
	return id
}

// track adds a time entry; an empty startAt leaves it without a time.
func (s *reportSeed) track(idIssue, idUser, tracked int64, startAt string) int64 {
	return s.insert(`INSERT INTO issues.track (id_issue, id_user, tracked, start_at) VALUES ($1, $2, $3, NULLIF($4::text, '')::timestamp) RETURNING id_track`,
		idIssue, idUser, tracked, startAt)
}

type reportRequest struct {
	project int64
	scope   string // raw JSON, used instead of project
	tz      string
	filters string
	blocks  string
	extra   string
}

func (r reportRequest) body() string {
	target := fmt.Sprintf(`"idProject":%d`, r.project)
	if r.scope != "" {
		target = `"scope":{"projects":` + r.scope + `}`
	}
	if r.tz == "" {
		r.tz = "UTC"
	}
	if r.filters == "" {
		r.filters = "[]"
	}
	return fmt.Sprintf(`{%s,"tz":"%s","definition":{"v":1,"filters":%s,"blocks":[%s]}%s}`, target, r.tz, r.filters, r.blocks, r.extra)
}

// queryBlock builds a table block when it groups and a number block otherwise.
func queryBlock(id, entity, measure, rest string) string {
	op, field := measure, ""
	for i, char := range measure {
		if char == ' ' {
			op, field = measure[:i], fmt.Sprintf(`,"field":"%s"`, measure[i+1:])
		}
	}
	var parsed struct {
		GroupBy []any `json:"groupBy"`
	}
	_ = json.Unmarshal([]byte(`{"x":0`+rest+`}`), &parsed)
	blockType := "number"
	if len(parsed.GroupBy) > 0 {
		blockType = "table"
	}
	return fmt.Sprintf(`{"id":"%s","type":"%s","title":"t","w":6,"query":{"entity":"%s","measure":{"op":"%s"%s}%s}}`,
		id, blockType, entity, op, field, rest)
}

func postReport(t *testing.T, app *issue.Application, token, body string) (int, string) {
	t.Helper()
	res := Request(t, app, "POST", "/api/private/report/query", body, token)
	return res.StatusCode, readBody(t, res)
}

func (s *reportSeed) queryAs(token string, req reportRequest) *model.ReportQueryRes {
	s.t.Helper()
	if req.project == 0 {
		req.project = s.idProject
	}
	status, raw := postReport(s.t, s.app, token, req.body())
	require.Equal(s.t, http.StatusOK, status, raw)
	var res model.ReportQueryRes
	require.NoError(s.t, json.Unmarshal([]byte(raw), &res))
	return &res
}

func (s *reportSeed) query(req reportRequest) *model.ReportQueryRes {
	s.t.Helper()
	return s.queryAs(s.token, req)
}

// one runs a single block and requires it to succeed.
func (s *reportSeed) one(req reportRequest) *model.ReportResult {
	s.t.Helper()
	res := s.query(req)
	require.Len(s.t, res.Results, 1)
	require.Equal(s.t, "ok", res.Results[0].Status, "%+v", res.Results[0].Error)
	return res.Results[0]
}

// number is the value of a block without groups.
func (s *reportSeed) number(entity, measure, rest string) float64 {
	s.t.Helper()
	result := s.one(reportRequest{blocks: queryBlock("n", entity, measure, rest)})
	require.Len(s.t, result.Rows, 1)
	require.Empty(s.t, result.Rows[0].Keys)
	require.NotNil(s.t, result.Rows[0].Value)
	return *result.Rows[0].Value
}

// flat renders rows as "label[/label]=value"; no value is "-", no label "(none)", the rest "(other)".
func flat(result *model.ReportResult) []string {
	lines := []string{}
	for _, row := range result.Rows {
		line := ""
		for i, key := range row.Keys {
			if i > 0 {
				line += "/"
			}
			switch {
			case key.IsNull:
				line += "(none)"
			case key.IsOther:
				line += "(other)"
			default:
				line += key.Label
			}
		}
		value := "-"
		if row.Value != nil {
			value = fmt.Sprintf("%g", *row.Value)
		}
		lines = append(lines, line+"="+value)
	}
	return lines
}
