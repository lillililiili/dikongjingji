-- One-time access grants. The access token itself is never stored or sent in a WebSocket URL.
CREATE TABLE support_socket_ticket (
    ticket_hash char(64) PRIMARY KEY,
    scope varchar(8) NOT NULL CHECK (scope IN ('CUSTOMER', 'PLATFORM', 'PROVIDER')),
    subject_id uuid NOT NULL,
    organization_id uuid,
    token_version integer NOT NULL,
    session_id uuid,
    access_expires_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX support_socket_ticket_expiration ON support_socket_ticket (expires_at);

-- NOTIFY is delivered only after commit and to all listeners in this database.
-- Do not include message contents. A redundant mark-as-read must not create a notification loop.
CREATE FUNCTION notify_support_conversation_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('support_conversation_changed', json_build_object(
        'conversationId', NEW.id, 'customerId', NEW.customer_id, 'organizationId', NEW.counterpart_org_id,
        'reason', CASE WHEN NEW.message_count <> OLD.message_count THEN 'message' ELSE 'read' END
    )::text);
    RETURN NULL;
END;
$$;
CREATE TRIGGER support_conversation_realtime AFTER UPDATE ON support_conversation
    FOR EACH ROW WHEN ((OLD.message_count, OLD.customer_unread, OLD.counterpart_unread)
        IS DISTINCT FROM (NEW.message_count, NEW.customer_unread, NEW.counterpart_unread))
    EXECUTE FUNCTION notify_support_conversation_change();
