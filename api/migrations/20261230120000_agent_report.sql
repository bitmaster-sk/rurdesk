-- +goose Up

-- A run of kind 'report' answers the owner of a conversation about a report.
ALTER TABLE agent.run
    DROP CONSTRAINT run_kind_check,
    ADD CONSTRAINT run_kind_check CHECK (kind IN ('issue', 'release_notes', 'chat', 'report')),
    DROP CONSTRAINT run_subject_check,
    ADD CONSTRAINT run_subject_check CHECK (
        (kind = 'issue' AND id_issue IS NOT NULL AND id_release IS NULL)
        OR (kind = 'release_notes' AND id_release IS NOT NULL AND id_issue IS NULL)
        OR (kind IN ('chat', 'report') AND id_issue IS NULL AND id_release IS NULL)
    );

ALTER TABLE agent.task
    DROP CONSTRAINT task_id_run_fkey,
    ADD CONSTRAINT task_id_run_fkey FOREIGN KEY (id_run) REFERENCES agent.run (id_run) ON DELETE CASCADE;

ALTER TABLE agent.conversation
    ADD COLUMN id_report bigint NULL REFERENCES issues.report (id_report) ON DELETE CASCADE,
    -- The report content of the newest messages was saved, dropped or replaced by the owner.
    ADD COLUMN is_draft_settled boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT conversation_user_report_key UNIQUE (id_user, id_report);
CREATE INDEX conversation_id_report_idx ON agent.conversation (id_report) WHERE id_report IS NOT NULL;

ALTER TABLE agent.conversation_message
    DROP CONSTRAINT conversation_message_kind_check,
    ADD CONSTRAINT conversation_message_kind_check
        CHECK (kind IN ('text', 'task_draft', 'error', 'code_refreshed', 'cancelled', 'report_draft')),
    -- The content of the report editor sent with a user message, or the draft of the agent.
    ADD COLUMN definition jsonb NULL,
    -- issues.report.update_at of the report the editor had open when the user message was sent.
    ADD COLUMN report_update_at timestamp NULL;

-- +goose Down

DELETE FROM agent.conversation WHERE id_report IS NOT NULL;
DELETE FROM agent.task WHERE id_run IN (SELECT id_run FROM agent.run WHERE kind = 'report');
DELETE FROM agent.run WHERE kind = 'report';

ALTER TABLE agent.task
    DROP CONSTRAINT task_id_run_fkey,
    ADD CONSTRAINT task_id_run_fkey FOREIGN KEY (id_run) REFERENCES agent.run (id_run);

ALTER TABLE agent.conversation_message
    DROP COLUMN report_update_at,
    DROP COLUMN definition,
    DROP CONSTRAINT conversation_message_kind_check,
    ADD CONSTRAINT conversation_message_kind_check
        CHECK (kind IN ('text', 'task_draft', 'error', 'code_refreshed', 'cancelled'));

DROP INDEX agent.conversation_id_report_idx;
ALTER TABLE agent.conversation
    DROP CONSTRAINT conversation_user_report_key,
    DROP COLUMN is_draft_settled,
    DROP COLUMN id_report;

ALTER TABLE agent.run
    DROP CONSTRAINT run_subject_check,
    ADD CONSTRAINT run_subject_check CHECK (
        (kind = 'issue' AND id_issue IS NOT NULL AND id_release IS NULL)
        OR (kind = 'release_notes' AND id_release IS NOT NULL AND id_issue IS NULL)
        OR (kind = 'chat' AND id_issue IS NULL AND id_release IS NULL)
    ),
    DROP CONSTRAINT run_kind_check,
    ADD CONSTRAINT run_kind_check CHECK (kind IN ('issue', 'release_notes', 'chat'));
