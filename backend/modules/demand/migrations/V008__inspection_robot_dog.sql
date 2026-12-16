-- 新增机器狗独立编码，保留历史协同记录，不从旧报价文字推断设备。
ALTER TABLE demand DROP CONSTRAINT ck_demand_service_method,
    ADD CONSTRAINT ck_demand_service_method CHECK (service_method IS NULL OR
        (type = 'INSPECTION' AND service_method IN ('ROBOT','ROBOT_DOG','UAV','UAV_ROBOT')) OR
        (type = 'MAINTENANCE' AND service_method IN ('ON_SITE_REPAIR','MAIL_IN','REMOTE_GUIDANCE')) OR
        (type = 'TECH_SUPPORT' AND service_method IN ('REMOTE_SUPPORT','ON_SITE_SUPPORT','HYBRID_SUPPORT')) OR
        (type = 'SURVEY' AND service_method IN ('UAV_SURVEY','GROUND_SURVEY','HYBRID_SURVEY')) OR
        (type = 'AERIAL' AND service_method = 'UAV_AERIAL'));

ALTER TABLE demand_inspection_booking DROP CONSTRAINT demand_inspection_booking_service_method_check,
    ADD CONSTRAINT demand_inspection_booking_service_method_check
        CHECK (service_method IN ('ROBOT','ROBOT_DOG','UAV','UAV_ROBOT'));
