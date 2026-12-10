CREATE TABLE support_reception_agent (
    operator_id uuid PRIMARY KEY,
    display_name varchar(120) NOT NULL,
    accepting boolean NOT NULL,
    lease_until timestamptz NOT NULL,
    last_turn bigint NOT NULL DEFAULT 0
);
CREATE SEQUENCE support_reception_turn;

ALTER TABLE support_conversation
    ADD COLUMN reception_state varchar(8),
    ADD COLUMN reception_owner uuid REFERENCES support_reception_agent(operator_id),
    ADD COLUMN reception_version integer NOT NULL DEFAULT 0,
    ADD COLUMN waiting_since timestamptz;

-- Historical replies stay closed; every outstanding customer request enters the initial queue.
UPDATE support_conversation c SET
    reception_state = CASE WHEN m.sender_side = 'CUSTOMER' THEN 'WAITING' ELSE 'ENDED' END,
    waiting_since = CASE WHEN m.sender_side = 'CUSTOMER' THEN c.last_message_at ELSE NULL END
FROM support_message m
WHERE c.counterpart_kind = 'PLATFORM' AND m.conversation_id = c.id AND m.seq = c.message_count;

ALTER TABLE support_conversation ADD CONSTRAINT ck_support_reception CHECK (
    CASE WHEN reception_state IS NULL THEN reception_owner IS NULL AND waiting_since IS NULL
         WHEN counterpart_kind <> 'PLATFORM' THEN false
         WHEN reception_state = 'WAITING' THEN reception_owner IS NULL AND waiting_since IS NOT NULL
         WHEN reception_state = 'ACTIVE' THEN reception_owner IS NOT NULL
         WHEN reception_state = 'ENDED' THEN waiting_since IS NULL
         ELSE false END
);
CREATE INDEX idx_support_reception_wait ON support_conversation (waiting_since, id) WHERE reception_state = 'WAITING';
CREATE INDEX idx_support_reception_owner ON support_conversation (reception_owner) WHERE reception_state = 'ACTIVE';

CREATE TABLE support_reception_event (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    conversation_id uuid NOT NULL REFERENCES support_conversation(id) ON DELETE CASCADE,
    action varchar(12) NOT NULL CHECK (action IN ('ENQUEUE','ASSIGN','TRANSFER','END','REQUEUE')),
    actor_id uuid,
    previous_owner uuid,
    new_owner uuid,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idx_support_reception_history ON support_reception_event (conversation_id, id);

CREATE OR REPLACE FUNCTION notify_support_conversation_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('support_conversation_changed', json_build_object(
        'conversationId', NEW.id, 'customerId', NEW.customer_id, 'organizationId', NEW.counterpart_org_id,
        'ownerId', NEW.reception_owner, 'previousOwnerId', OLD.reception_owner,
        'waiting', (NEW.reception_state IS NOT DISTINCT FROM 'WAITING'),
        'previousWaiting', (OLD.reception_state IS NOT DISTINCT FROM 'WAITING'),
        'reason', CASE WHEN NEW.message_count <> OLD.message_count THEN 'message'
                       WHEN NEW.reception_version <> OLD.reception_version THEN 'assignment' ELSE 'read' END
    )::text);
    RETURN NULL;
END;
$$;
DROP TRIGGER support_conversation_realtime ON support_conversation;
CREATE TRIGGER support_conversation_realtime AFTER UPDATE ON support_conversation
    FOR EACH ROW WHEN ((OLD.message_count, OLD.customer_unread, OLD.counterpart_unread, OLD.reception_version)
        IS DISTINCT FROM (NEW.message_count, NEW.customer_unread, NEW.counterpart_unread, NEW.reception_version))
    EXECUTE FUNCTION notify_support_conversation_change();
