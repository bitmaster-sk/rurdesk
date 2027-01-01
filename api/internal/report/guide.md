# Report definition

A report is one JSON object. It says which blocks to show and how each one counts; the server computes
the numbers each time the report is opened. Never put computed numbers into it.

## Shape

- `v`: always 1.
- `filters`: the filters above the report, may be empty. A filter has
  - `id`: unique among the filters,
  - `control`: one of the catalog controls,
  - `targets`: for `issue`, `track` or both, the field the filter limits. Take the field from the targets of the control,
  - `default` (optional): the value everybody starts with, in the form of the control's kind.
- `blocks`: shown in this order in rows 12 columns wide. A block has
  - `id`: unique among the blocks,
  - `type`: one of the catalog blocks,
  - `title`: short plain text,
  - `w`: width in columns, one of the catalog widths,
  - `query`: every type except `text`,
  - `filters` (optional): exceptions from the filters above, by filter id: `null` makes the block ignore the filter, a field name points it at another field,
  - `text`: only the type `text`, plain text without Markdown.
- `query`:
  - `entity`: `issue` for tasks, `track` for time entries,
  - `measure`: `{"op": ..., "field": ...}` from the measures of the entity; `count` has no field,
  - `groupBy`: a list of `{"field": ...}`; how many depends on the block type (`minGroups`, `maxGroups`). The second one splits the first into series,
  - `where` (optional): conditions of this block only, keys from `where` of the entity; all of them must hold,
  - `limit` (optional): how many groups to show,
  - `order` (optional): `value` puts the largest group first, `label` sorts by name.

## Values

- `names`: a list of names exactly as written in the project, for example `["To do", "Review"]`. Look them up with the tools (`list_states`, `list_severities`, `list_issue_types`, `list_tags`, `get_project_context`). A name the project does not have matches nothing.
- `users`, `projects`: a list of numeric ids.
- `period`: `{"within": "30d"}` for the last 30 days, or days `{"from": "2026-01-01", "to": "2026-03-31"}`, one of them may be left out.
- `flag`: `true` or `false`.
- `null` inside a list means tasks without a value, for example `"assignees": [null]`. Only where the condition is nullable.

## Rules the catalog does not show

- A time field in `groupBy` must be the first one and needs a `bucket`: `day`, `week` or `month`. Other fields have no bucket.
- A block of the entity `track` can also use the conditions of the task the time belongs to.
- A period filter usually fits new tasks and tracked time. A block about open tasks should ignore it: `"filters": {"period": null}`.
- A report is opened again and again. For "the last ..." use a rolling period (`{"within": "90d"}` for the last 3 months), never days counted from today. Use `from` and `to` only for a period the user fixed, such as a quarter or a date.
- The widths of the blocks in a row should add up to 12, otherwise the rest of the row stays empty.
- Closed tasks over time: group by `closedAt` or limit it in `where`. It counts only tasks that are closed now, so `isOpen` is not needed. `updatedAt` is not the time of closing.
- `leadTime` runs from creating a task to closing it, `cycleTime` from starting the work on it to closing it. Both are calendar time with nights and weekends and count only closed tasks. Prefer `median` to `avg`, one forgotten task distorts an average; `p85` is the time most tasks fit into.
- The report itself shows how many closed tasks such a block could count, older ones may have no time of closing. Do not repeat it in a text block.
- The unit of a time value is a second and the report formats it; do not convert it.
- Only what the catalog lists can be reported. When the user wants something else, say so and offer the closest report.

## Examples

Open tasks and who has them:

```json
{
  "v": 1,
  "filters": [],
  "blocks": [
    {"id": "open", "type": "number", "title": "Open tasks", "w": 6, "query": {"entity": "issue", "measure": {"op": "count"}, "where": {"isOpen": true}}},
    {"id": "unassigned", "type": "number", "title": "Open tasks nobody has", "w": 6, "query": {"entity": "issue", "measure": {"op": "count"}, "where": {"isOpen": true, "assignees": [null]}}},
    {"id": "by-person", "type": "bar", "title": "Open tasks by person and severity", "w": 12, "query": {"entity": "issue", "measure": {"op": "count"}, "groupBy": [{"field": "assignee"}, {"field": "severity"}], "where": {"isOpen": true}}}
  ]
}
```

Tracked time with filters for the period and the people:

```json
{
  "v": 1,
  "filters": [
    {"id": "period", "control": "dateRange", "targets": {"issue": "createdAt", "track": "startAt"}, "default": {"within": "30d"}},
    {"id": "people", "control": "users", "targets": {"issue": "assignee", "track": "user"}}
  ],
  "blocks": [
    {"id": "total", "type": "number", "title": "Tracked time", "w": 4, "query": {"entity": "track", "measure": {"op": "sum", "field": "tracked"}}},
    {"id": "by-week", "type": "line", "title": "Tracked time by week", "w": 8, "query": {"entity": "track", "measure": {"op": "sum", "field": "tracked"}, "groupBy": [{"field": "startAt", "bucket": "week"}]}},
    {"id": "by-task", "type": "table", "title": "Tasks with the most tracked time", "w": 12, "query": {"entity": "track", "measure": {"op": "sum", "field": "tracked"}, "groupBy": [{"field": "issue"}], "limit": 10}},
    {"id": "open", "type": "pie", "title": "Open tasks by status", "w": 12, "filters": {"period": null}, "query": {"entity": "issue", "measure": {"op": "count"}, "groupBy": [{"field": "state"}], "where": {"isOpen": true}}}
  ]
}
```

A fixed period, names from the project and a text:

```json
{
  "v": 1,
  "filters": [{"id": "tags", "control": "tags", "targets": {"issue": "tag"}}],
  "blocks": [
    {"id": "note", "type": "text", "title": "About", "w": 12, "text": "Tasks created in the first quarter."},
    {"id": "new-by-month", "type": "bar", "title": "New tasks by month and type", "w": 6, "query": {"entity": "issue", "measure": {"op": "count"}, "groupBy": [{"field": "createdAt", "bucket": "month"}, {"field": "issueType"}], "where": {"createdAt": {"from": "2026-01-01", "to": "2026-03-31"}}}},
    {"id": "estimated", "type": "table", "title": "Average estimate by severity", "w": 6, "query": {"entity": "issue", "measure": {"op": "avg", "field": "estimated"}, "groupBy": [{"field": "severity"}], "where": {"states": ["To do", "In progress"]}, "order": "label"}}
  ]
}
```

Closed tasks and how long they take:

```json
{
  "v": 1,
  "filters": [{"id": "period", "control": "dateRange", "targets": {"issue": "closedAt"}, "default": {"within": "90d"}}],
  "blocks": [
    {"id": "closed", "type": "bar", "title": "Closed tasks by week", "w": 6, "query": {"entity": "issue", "measure": {"op": "count"}, "groupBy": [{"field": "closedAt", "bucket": "week"}]}},
    {"id": "cycle", "type": "line", "title": "Median cycle time by week", "w": 6, "query": {"entity": "issue", "measure": {"op": "median", "field": "cycleTime"}, "groupBy": [{"field": "closedAt", "bucket": "week"}]}},
    {"id": "lead", "type": "table", "title": "85 % of tasks are closed within", "w": 12, "query": {"entity": "issue", "measure": {"op": "p85", "field": "leadTime"}, "groupBy": [{"field": "issueType"}]}}
  ]
}
```
