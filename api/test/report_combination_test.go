package test

import (
	"fmt"
	"math"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/require"
)

// expectedRow is a task or a time entry as the test wrote it: labels by field and numbers by measure.
type expectedRow struct {
	labels  map[string][]string
	numbers map[string]float64
	skipped map[string]bool // measures that do not count the row
}

func label(name string) []string {
	if name == "" {
		return []string{"(none)"}
	}
	return []string{name}
}

func expectedCells(rows []expectedRow, measure model.ReportCatalogMeasure, fields []string) map[string]float64 {
	sums, counts, values := map[string]float64{}, map[string]float64{}, map[string][]float64{}
	for _, row := range rows {
		if row.skipped[measure.Op+" "+measure.Field] {
			continue
		}
		combinations := []string{""}
		for i, field := range fields {
			next := []string{}
			for _, prefix := range combinations {
				for _, value := range row.labels[field] {
					if i > 0 {
						value = prefix + "/" + value
					}
					next = append(next, value)
				}
			}
			combinations = next
		}
		for _, key := range combinations {
			counts[key]++
			sums[key] += row.numbers[measure.Field]
			values[key] = append(values[key], row.numbers[measure.Field])
		}
	}
	switch measure.Op {
	case "count":
		return counts
	case "avg":
		for key := range sums {
			sums[key] /= counts[key]
		}
	case "median", "p85":
		for key := range sums {
			sums[key] = percentile(values[key], map[string]float64{"median": 0.5, "p85": 0.85}[measure.Op])
		}
	}
	return sums
}

// percentile interpolates between the two nearest values.
func percentile(values []float64, fraction float64) float64 {
	sorted := slices.Sorted(slices.Values(values))
	position := fraction * float64(len(sorted)-1)
	below := int(position)
	above := min(below+1, len(sorted)-1)
	return sorted[below] + (sorted[above]-sorted[below])*(position-float64(below))
}

func TestReportQuery_EveryCombinationOfTheCatalog(t *testing.T) {
	s := newReportSeed(t, "combo-a")
	other := createProject(t, s.app, s.token, "combo-b")
	random := rand.New(rand.NewPCG(337, 1))
	people := map[int64]string{0: ""}
	idsPerson := []int64{0}
	for _, name := range []string{"Jan", "Eva", "Ivo"} {
		id := s.user(name)
		people[id] = name
		idsPerson = append(idsPerson, id)
	}
	type option struct {
		id   int64
		name string
	}
	type dictionary struct{ states, severities, types, tags, sprints []option }
	dictionaries := map[int64]dictionary{}
	for i, idProject := range []int64{s.idProject, other} {
		var d dictionary
		none := option{}
		d.states = []option{none, {s.state(idProject, "Rx open", false), "Rx open"}, {s.state(idProject, "Rx done", true), "Rx done"}}
		d.severities = []option{none, {s.severity(idProject, "Rx low", "#000000"), "Rx low"}, {s.severity(idProject, "Rx high", "#000000"), "Rx high"}}
		d.types = []option{none, {s.issueType(idProject, "Rx type"), "Rx type"}}
		d.tags = []option{{s.tag(idProject, "rx-a"), "rx-a"}, {s.tag(idProject, "rx-b"), "rx-b"}}
		name := fmt.Sprintf("Rx sprint %d", i)
		d.sprints = []option{none, {s.sprint(idProject, name), name}}
		dictionaries[idProject] = d
	}
	pick := func(options []option) option { return options[random.IntN(len(options))] }
	month := func() string { return fmt.Sprintf("2026-%02d-15 12:00", 1+random.IntN(5)) }
	monthLabel := func(at string) []string {
		if at == "" {
			return []string{"(none)"}
		}
		return []string{at[:7] + "-01"}
	}

	rows := map[string][]expectedRow{}
	for i := range 40 {
		idProject, projectName := s.idProject, "combo-a"
		if i%3 == 0 {
			idProject, projectName = other, "combo-b"
		}
		d := dictionaries[idProject]
		state, severity, issueType, sprint := pick(d.states), pick(d.severities), pick(d.types), pick(d.sprints)
		seed := seedIssue{
			idProject: idProject, title: fmt.Sprintf("combo %02d", i),
			idState: state.id, idSeverity: severity.id, idType: issueType.id, idSprint: sprint.id,
			idAssignee: idsPerson[random.IntN(4)], idAuthor: idsPerson[1+random.IntN(3)],
			createdAt: month(), updatedAt: month(),
			estimated: int64(random.IntN(3)) * 3600, tracked: int64(random.IntN(3)) * 60, isSummary: random.IntN(5) == 0,
		}
		tags := []string{}
		for _, tag := range d.tags {
			if random.IntN(2) == 0 {
				seed.idsTag = append(seed.idsTag, tag.id)
				tags = append(tags, tag.name)
			}
		}
		if len(tags) == 0 {
			tags = label("")
		}
		row := expectedRow{
			labels: map[string][]string{
				"project": label(projectName), "state": label(state.name), "severity": label(severity.name),
				"issueType": label(issueType.name), "sprint": label(sprint.name), "tag": tags,
				"assignee": label(people[seed.idAssignee]), "author": label(people[seed.idAuthor]),
				"isOpen":    label(fmt.Sprint(state.name != "Rx done")),
				"createdAt": monthLabel(seed.createdAt), "updatedAt": monthLabel(seed.updatedAt),
			},
			numbers: map[string]float64{"estimated": float64(seed.estimated), "tracked": float64(seed.tracked)},
			skipped: map[string]bool{
				"sum estimated": seed.isSummary, "avg estimated": seed.isSummary || seed.estimated == 0,
			},
		}
		if random.IntN(3) > 0 {
			seed.points = points(random.IntN(8))
			row.numbers["points"] = float64(*seed.points)
		} else {
			row.skipped["avg points"] = true
		}
		// A time of closing may be missing, or stay on a task whose state is not final.
		closed, started := time.Time{}, time.Time{}
		if random.IntN(4) > 0 {
			closed = time.Date(2026, time.Month(6+random.IntN(3)), 1+random.IntN(28), random.IntN(24), 0, 0, 0, time.UTC)
			seed.closedAt = closed.Format(time.DateTime)
		}
		if random.IntN(4) > 0 {
			started = time.Date(2026, 5, 16+random.IntN(10), random.IntN(24), 0, 0, 0, time.UTC)
			seed.startedAt = started.Format(time.DateTime)
		}
		isClosed := state.name == "Rx done" && !closed.IsZero()
		if isClosed {
			created, err := time.Parse("2006-01-02 15:04", seed.createdAt)
			require.NoError(t, err)
			row.labels["closedAt"] = monthLabel(seed.closedAt)
			row.numbers["leadTime"] = closed.Sub(created).Seconds()
			row.numbers["cycleTime"] = closed.Sub(started).Seconds()
		}
		for _, op := range []string{"avg", "median", "p85"} {
			row.skipped[op+" leadTime"] = !isClosed
			row.skipped[op+" cycleTime"] = !isClosed || started.IsZero()
		}
		idIssue := s.issue(seed)
		rows["issue"] = append(rows["issue"], row)

		for range random.IntN(3) {
			startAt := month()
			if random.IntN(6) == 0 {
				startAt = ""
			}
			idUser, tracked := idsPerson[1+random.IntN(3)], int64(1+random.IntN(100))
			s.track(idIssue, idUser, tracked, startAt)
			rows["track"] = append(rows["track"], expectedRow{
				labels: map[string][]string{
					"project": label(projectName), "user": label(people[idUser]), "issue": label(seed.title), "startAt": monthLabel(startAt),
				},
				numbers: map[string]float64{"tracked": float64(tracked)},
			})
		}
	}

	scope := fmt.Sprintf("[%d,%d]", s.idProject, other)
	compared := 0
	check := func(entity string, measure model.ReportCatalogMeasure, fields []string) {
		groups := make([]string, len(fields))
		for i, field := range fields {
			groups[i] = fmt.Sprintf(`{"field":"%s"}`, field)
			if strings.HasSuffix(field, "At") {
				groups[i] = fmt.Sprintf(`{"field":"%s","bucket":"month"}`, field)
			}
		}
		rest := ""
		if len(fields) > 0 {
			rest = group(strings.Join(groups, ",")) + `,"limit":100`
		}
		name := fmt.Sprintf("%s %s %s by %v", entity, measure.Op, measure.Field, fields)
		result := s.one(reportRequest{scope: scope, blocks: queryBlock("a", entity, strings.TrimSpace(measure.Op+" "+measure.Field), rest)})
		require.False(t, result.HasOther, name)
		got := map[string]float64{}
		want := expectedCells(rows[entity], measure, fields)
		for _, row := range result.Rows {
			key := strings.SplitN(flat(&model.ReportResult{Rows: []model.ReportRow{row}})[0], "=", 2)[0]
			_, isExpected := want[key]
			// A time axis also returns buckets without any row.
			if !isExpected && len(fields) > 0 && strings.HasSuffix(fields[0], "At") && (row.Value == nil || *row.Value == 0) {
				continue
			}
			require.NotContains(t, got, key, name)
			require.NotNil(t, row.Value, name+" "+key)
			got[key] = math.Round(*row.Value*1e6) / 1e6
		}
		for key := range want {
			want[key] = math.Round(want[key]*1e6) / 1e6
		}
		require.Equal(t, want, got, name)
		compared++
	}

	for _, entity := range injector.GetReportService().Catalog().Entities {
		for _, measure := range entity.Measures {
			check(entity.Name, measure, nil)
			for _, first := range entity.Fields {
				check(entity.Name, measure, []string{first.Name})
				for _, second := range entity.Fields {
					// A series holds fewer tasks than there are, the rest would end in "other".
					if second.Name == first.Name || len(second.Buckets) > 0 || second.Name == "issue" {
						continue
					}
					check(entity.Name, measure, []string{first.Name, second.Name})
				}
			}
		}
	}
	require.Equal(t, 1489, compared, "every measure alone, by each field and by each pair of fields")
}
