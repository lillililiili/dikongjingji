-- 目录预约由客户选服务及时段。需求履约按服务商报价安排进场。
ALTER TABLE inspection_reservation
    ALTER COLUMN service_id DROP NOT NULL,
    ALTER COLUMN preferred_service_date DROP NOT NULL,
    ALTER COLUMN preferred_time_slot_code DROP NOT NULL,
    ADD CONSTRAINT ck_inspection_reservation_source_fields CHECK (
        (service_id IS NOT NULL AND preferred_service_date IS NOT NULL AND preferred_time_slot_code IS NOT NULL)
        OR (service_id IS NULL AND provider_id IS NOT NULL AND preferred_service_date IS NULL AND preferred_time_slot_code IS NULL)
    );

ALTER TABLE inspection_plan_visit ADD COLUMN arrival_time time;
