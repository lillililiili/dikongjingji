-- 需求中的 NULL 表示由服务商推荐。报价用独立字段，旧版自由文本只作说明。
ALTER TABLE demand ADD COLUMN service_method varchar(32),
    ADD CONSTRAINT ck_demand_service_method CHECK (service_method IS NULL OR
        (type = 'INSPECTION' AND service_method IN ('UAV','ROBOT','UAV_ROBOT')) OR
        (type = 'MAINTENANCE' AND service_method IN ('ON_SITE_REPAIR','MAIL_IN','REMOTE_GUIDANCE')) OR
        (type = 'TECH_SUPPORT' AND service_method IN ('REMOTE_SUPPORT','ON_SITE_SUPPORT','HYBRID_SUPPORT')) OR
        (type = 'SURVEY' AND service_method IN ('UAV_SURVEY','GROUND_SURVEY','HYBRID_SURVEY')) OR
        (type = 'AERIAL' AND service_method = 'UAV_AERIAL'));

ALTER TABLE demand_quote ADD COLUMN service_method varchar(32);
ALTER TABLE demand_inspection_booking ADD COLUMN service_method varchar(32)
    CHECK (service_method IN ('UAV','ROBOT','UAV_ROBOT'));
