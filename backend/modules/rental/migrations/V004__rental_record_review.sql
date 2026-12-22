-- 原有记录没有签收凭证，保持人工确认；已完成的订单不重算起止时间。
ALTER TABLE rental_record
    ADD COLUMN revision uuid NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN has_proof boolean NOT NULL DEFAULT false,
    ADD COLUMN review_state varchar(16) NOT NULL DEFAULT 'NONE'
        CHECK (review_state IN ('NONE','PENDING','VERIFIED','DISPUTED','CORRECTION','RESOLVED')),
    ADD COLUMN objection varchar(300),
    ADD COLUMN review_note varchar(300),
    ADD COLUMN reviewed_by uuid REFERENCES identity_user(id),
    ADD COLUMN confirmed_via varchar(12) CHECK (confirmed_via IN ('CUSTOMER','AUTO','OPERATOR')),
    DROP CONSTRAINT ck_rental_record_confirmed;
UPDATE rental_record SET confirmed_via = 'CUSTOMER' WHERE confirmed_at IS NOT NULL;
ALTER TABLE rental_record ADD CONSTRAINT ck_rental_record_confirmed CHECK (
    (confirmed_at IS NULL AND confirmed_by IS NULL AND confirmed_via IS NULL)
    OR (confirmed_at IS NOT NULL AND confirmed_via IS NOT NULL AND (
        (confirmed_by IS NOT NULL AND confirmed_via IN ('CUSTOMER','OPERATOR'))
        OR (confirmed_by IS NULL AND confirmed_via = 'AUTO' AND has_proof AND review_state = 'VERIFIED'
            AND objection IS NULL AND confirmed_at >= recorded_at + interval '24 hours')
    ))
);
CREATE UNIQUE INDEX uq_rental_record_revision ON rental_record(revision);
CREATE INDEX idx_rental_record_review ON rental_record(review_state, recorded_at, order_id)
    WHERE confirmed_at IS NULL;

-- 保留重录前的凭证版本、异议及运营处理人，历史版本不能用当前订单的接口读取。
CREATE TABLE rental_record_history (
    order_id uuid NOT NULL REFERENCES rental_order(id) ON DELETE CASCADE,
    kind varchar(12) NOT NULL,
    version integer NOT NULL,
    snapshot jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (order_id, kind, version)
);
CREATE FUNCTION archive_rental_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO rental_record_history (order_id,kind,version,snapshot)
    VALUES (OLD.order_id,OLD.kind,OLD.version,to_jsonb(OLD));
    RETURN NEW;
END;
$$;
CREATE TRIGGER archive_rental_record_before_update BEFORE UPDATE ON rental_record
    FOR EACH ROW EXECUTE FUNCTION archive_rental_record();

-- 系统确认没有操作账号。具体确认方式由同一事务写入的记录标明。
ALTER TABLE rental_event DROP CONSTRAINT ck_rental_event_actor;
ALTER TABLE rental_event ADD CONSTRAINT ck_rental_event_actor CHECK (
    actor_id IS NOT NULL
    OR event_type IN ('CLOSED_NO_QUOTE','QUOTE_EXPIRED','PAYMENT_CONFIRMED','PAYMENT_CLOSED',
                      'LATE_PAYMENT_REFUSED','QUOTE_REOPENED','HANDOVER_CONFIRMED','RETURN_CONFIRMED')
);
