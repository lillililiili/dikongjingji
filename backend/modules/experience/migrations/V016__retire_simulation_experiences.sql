DELETE FROM experience_record
WHERE kind = 'SIMULATION'
   OR experience_id IN (SELECT id FROM experience_item WHERE type = 'SIMULATION');

DELETE FROM experience_item_change
WHERE experience_id IN (SELECT id FROM experience_item WHERE type = 'SIMULATION');

DELETE FROM experience_item WHERE type = 'SIMULATION';

ALTER TABLE experience_item
    DROP CONSTRAINT experience_item_type_check,
    ADD CONSTRAINT experience_item_type_check CHECK (type IN ('RECORDED_DEMO', 'SOFTWARE_TRIAL', 'COURSE_TRIAL')),
    DROP CONSTRAINT ck_experience_item_template_type,
    DROP CONSTRAINT experience_item_simulation_template_check,
    ADD CONSTRAINT experience_item_simulation_template_check CHECK (simulation_template IS NULL);

ALTER TABLE experience_record
    DROP CONSTRAINT ck_experience_record_simulation,
    DROP CONSTRAINT experience_record_kind_check,
    ADD CONSTRAINT experience_record_kind_check CHECK (kind = 'TRIAL');

CREATE OR REPLACE FUNCTION experience_item_snapshot(i experience_item) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('type', i.type, 'title', i.title, 'coverUrl', i.cover_url, 'productId', i.product_id)
$$;

UPDATE experience_record SET item_snapshot = item_snapshot - 'simulationTemplate'
WHERE item_snapshot ? 'simulationTemplate';
