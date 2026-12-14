-- 目录直接预约由服务商回复费用和时间。历史报价单继续保留完整的中选快照。
ALTER TABLE service_order
    ADD COLUMN requested_visit_at timestamptz,
    ADD COLUMN booking_key uuid,
    ALTER COLUMN demand_id DROP NOT NULL,
    ALTER COLUMN quote_id DROP NOT NULL,
    ALTER COLUMN quote_version DROP NOT NULL,
    ALTER COLUMN quote_method DROP NOT NULL,
    ALTER COLUMN quote_schedule DROP NOT NULL,
    ALTER COLUMN quote_duration_days DROP NOT NULL,
    ALTER COLUMN quote_deliverables DROP NOT NULL,
    ALTER COLUMN amount_minor DROP NOT NULL,
    ADD CONSTRAINT ck_service_order_origin CHECK (
        (booking_key IS NULL AND requested_visit_at IS NULL AND demand_id IS NOT NULL AND quote_id IS NOT NULL
            AND quote_version IS NOT NULL AND quote_method IS NOT NULL AND quote_schedule IS NOT NULL
            AND quote_duration_days IS NOT NULL AND quote_deliverables IS NOT NULL AND amount_minor IS NOT NULL)
        OR (booking_key IS NOT NULL AND requested_visit_at IS NOT NULL AND source_service_id IS NOT NULL
            AND demand_id IS NULL AND quote_id IS NULL AND quote_version IS NULL AND quote_method IS NULL
            AND quote_schedule IS NULL AND quote_duration_days IS NULL AND quote_deliverables IS NULL
            AND ((plan_version IS NULL AND amount_minor IS NULL) OR (plan_version IS NOT NULL AND amount_minor IS NOT NULL)))
    );
CREATE UNIQUE INDEX uq_service_order_booking_key ON service_order(account_id, booking_key) WHERE booking_key IS NOT NULL;
