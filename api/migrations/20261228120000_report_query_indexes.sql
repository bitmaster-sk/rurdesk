-- +goose NO TRANSACTION
-- +goose Up
DROP INDEX CONCURRENTLY IF EXISTS issues.idx_issue_project;
CREATE INDEX CONCURRENTLY idx_issue_project ON issues.issue (id_project);
DROP INDEX CONCURRENTLY IF EXISTS issues.idx_track_issue;
CREATE INDEX CONCURRENTLY idx_track_issue ON issues.track (id_issue);
DROP INDEX CONCURRENTLY IF EXISTS issues.idx_track_start_at;
CREATE INDEX CONCURRENTLY idx_track_start_at ON issues.track (start_at);

-- +goose Down
DROP INDEX CONCURRENTLY IF EXISTS issues.idx_track_start_at;
DROP INDEX CONCURRENTLY IF EXISTS issues.idx_track_issue;
DROP INDEX CONCURRENTLY IF EXISTS issues.idx_issue_project;
