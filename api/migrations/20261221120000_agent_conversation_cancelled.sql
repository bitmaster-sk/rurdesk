-- +goose Up

-- A turn the owner stopped ends with a system message of kind 'cancelled'.
ALTER TABLE agent.conversation_message
    DROP CONSTRAINT conversation_message_kind_check,
    ADD CONSTRAINT conversation_message_kind_check
        CHECK (kind IN ('text', 'task_draft', 'error', 'code_refreshed', 'cancelled'));

-- +goose Down

UPDATE agent.conversation_message SET kind = 'error', body = 'user_stopped' WHERE kind = 'cancelled';

ALTER TABLE agent.conversation_message
    DROP CONSTRAINT conversation_message_kind_check,
    ADD CONSTRAINT conversation_message_kind_check
        CHECK (kind IN ('text', 'task_draft', 'error', 'code_refreshed'));
