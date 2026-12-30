-- +goose Up
CREATE TABLE issues.report (
    id_report   bigserial PRIMARY KEY,
    id_project  bigint NOT NULL REFERENCES projects.project(id_project) ON DELETE CASCADE,
    name        text NOT NULL,
    description text NOT NULL DEFAULT '',
    definition  jsonb NOT NULL,
    is_shared   boolean NOT NULL DEFAULT false,
    create_at   timestamp NOT NULL DEFAULT (now() at time zone 'utc'),
    create_by   bigint NOT NULL REFERENCES users.user(id_user) ON DELETE CASCADE,
    update_at   timestamp NOT NULL DEFAULT (now() at time zone 'utc'),
    update_by   bigint REFERENCES users.user(id_user) ON DELETE SET NULL
);
CREATE INDEX idx_report_project ON issues.report(id_project);

-- +goose Down
DROP TABLE issues.report;
