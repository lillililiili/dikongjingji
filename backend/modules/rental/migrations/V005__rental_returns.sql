-- 上门时间以北京时间展示，历次提交、商家确认和实际归还分别保留。
CREATE TABLE rental_return_appointment (
    id uuid PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES rental_order(id) ON DELETE CASCADE,
    requested_by uuid NOT NULL REFERENCES identity_user(id),
    requested_at timestamptz NOT NULL,
    pickup_at timestamptz NOT NULL CHECK (pickup_at > requested_at),
    confirmed_by uuid REFERENCES identity_user(id),
    confirmed_at timestamptz,
    superseded_at timestamptz,
    CHECK ((confirmed_at IS NULL) = (confirmed_by IS NULL)),
    CHECK (confirmed_at IS NULL OR confirmed_at >= requested_at)
);
CREATE UNIQUE INDEX uq_rental_pickup_current ON rental_return_appointment(order_id)
    WHERE superseded_at IS NULL;
CREATE INDEX idx_rental_pickup_history ON rental_return_appointment(order_id, requested_at);
CREATE TABLE rental_return_reminder (
    order_id uuid NOT NULL REFERENCES rental_order(id) ON DELETE CASCADE,
    phase varchar(16) NOT NULL CHECK (phase IN ('TWO_DAYS','TOMORROW','TODAY','OVERDUE')),
    sent_at timestamptz NOT NULL,
    PRIMARY KEY (order_id, phase)
);
CREATE INDEX idx_rental_return_end ON rental_contract(end_date, order_id);
