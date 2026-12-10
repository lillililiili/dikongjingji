-- Only system-generated closure messages carry an event. Historical messages and receipts stay unchanged.
ALTER TABLE support_message ADD COLUMN system_event varchar(32),
    ADD CONSTRAINT ck_support_message_system_event CHECK (
        system_event IS NULL OR
        (system_event = 'RECEPTION_ENDED' AND sender_side = 'COUNTERPART' AND kind = 'TEXT')
    );
