-- +goose Up

-- When work on the issue started and when it was closed, in UTC. closed_at counts only while the issue is
-- in a final state.
ALTER TABLE issues.issue
    ADD COLUMN started_at timestamp NULL,
    ADD COLUMN closed_at timestamp NULL;

-- An entry tells how the class of the state changed. A deleted state has no class.
WITH entry AS (
    SELECT
        h.id_issue_history,
        h.id_issue,
        h.create_at,
        CASE WHEN jsonb_typeof(h.old_value) IS DISTINCT FROM 'number' THEN 'start'
             WHEN old_state.final THEN 'final' WHEN old_state.start THEN 'start'
             WHEN old_state.id_state IS NOT NULL THEN 'middle' END AS old_class,
        CASE WHEN jsonb_typeof(h.new_value) IS DISTINCT FROM 'number' THEN 'start'
             WHEN new_state.final THEN 'final' WHEN new_state.start THEN 'start'
             WHEN new_state.id_state IS NOT NULL THEN 'middle' END AS new_class
    FROM issues.issue_history h
    LEFT JOIN issues.state old_state ON to_jsonb(old_state.id_state) = h.old_value
    LEFT JOIN issues.state new_state ON to_jsonb(new_state.id_state) = h.new_value
    WHERE h.field = 'state'
),
-- The start is known only when the history begins before the work did.
started AS (
    SELECT id_issue, min(create_at) FILTER (WHERE new_class = 'middle') AS started_at
    FROM entry
    GROUP BY id_issue
    HAVING (array_agg(old_class ORDER BY id_issue_history))[1] = 'start'
),
-- The last entry other than a move between final states closed the issue, unless it left it open.
closed AS (
    SELECT DISTINCT ON (id_issue)
        id_issue,
        CASE WHEN new_class = 'final' AND old_class IN ('start', 'middle') THEN create_at END AS closed_at
    FROM entry
    WHERE (old_class = 'final' AND new_class = 'final') IS NOT TRUE
    ORDER BY id_issue, id_issue_history DESC
),
known AS (
    SELECT
        i.id_issue,
        started.started_at,
        CASE WHEN current_state.final THEN closed.closed_at END AS closed_at
    FROM issues.issue i
    LEFT JOIN issues.state current_state ON current_state.id_state = i.id_state
    LEFT JOIN started ON started.id_issue = i.id_issue
    LEFT JOIN closed ON closed.id_issue = i.id_issue
)
UPDATE issues.issue i
SET started_at = known.started_at, closed_at = known.closed_at
FROM known
WHERE known.id_issue = i.id_issue AND (known.started_at IS NOT NULL OR known.closed_at IS NOT NULL);

CREATE INDEX idx_issue_closed_at ON issues.issue (closed_at);

-- +goose Down
DROP INDEX issues.idx_issue_closed_at;

ALTER TABLE issues.issue
    DROP COLUMN closed_at,
    DROP COLUMN started_at;
