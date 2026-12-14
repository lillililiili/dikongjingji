ALTER TABLE demand
    ADD COLUMN site_longitude double precision,
    ADD COLUMN site_latitude double precision,
    ADD CONSTRAINT ck_demand_site_point CHECK (
        (site_longitude IS NULL AND site_latitude IS NULL) OR
        (site_longitude IS NOT NULL AND site_latitude IS NOT NULL AND
         site_longitude BETWEEN -180 AND 180 AND site_latitude BETWEEN -90 AND 90)
    );

-- 选定报价时即锁定履约来源。现场资料补齐后才关联巡检执行记录。
ALTER TABLE demand_inspection_booking
    ALTER COLUMN reservation_id DROP NOT NULL,
    ALTER COLUMN idempotency_key DROP NOT NULL,
    ALTER COLUMN request_hash DROP NOT NULL,
    ADD CONSTRAINT ck_inspection_demand_site_fields CHECK (
        (reservation_id IS NULL AND idempotency_key IS NULL AND request_hash IS NULL)
        OR (reservation_id IS NOT NULL AND idempotency_key IS NOT NULL AND request_hash IS NOT NULL)
    );

INSERT INTO demand_inspection_booking
    (demand_id, quote_id, quote_version, provider_id, provider_name, amount_minor, summary, account_id, created_at)
SELECT d.id, q.id, q.quote_version, q.provider_id, org.organization_name,
       q.amount_minor, q.method, d.account_id, d.chosen_at
FROM demand d JOIN demand_quote q ON q.id = d.chosen_quote_id AND q.demand_id = d.id
JOIN identity_organization org ON org.id = q.provider_id
WHERE d.type = 'INSPECTION' AND d.status = 'CHOSEN' AND q.status = 'CHOSEN'
  AND q.quote_version = d.chosen_quote_version
ON CONFLICT (demand_id) DO NOTHING;
