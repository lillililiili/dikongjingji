-- 仅保存中选报价的实际服务方式。目录直接预约与历史订单继续使用原有的人工发布流程。
ALTER TABLE service_order ADD COLUMN service_method varchar(32),
    ADD CONSTRAINT ck_order_service_method CHECK (service_method IS NULL OR
        (type = 'MAINTENANCE' AND service_method IN ('ON_SITE_REPAIR','MAIL_IN','REMOTE_GUIDANCE')) OR
        (type = 'TECH_SUPPORT' AND service_method IN ('REMOTE_SUPPORT','ON_SITE_SUPPORT','HYBRID_SUPPORT')) OR
        (type = 'SURVEY' AND service_method IN ('UAV_SURVEY','GROUND_SURVEY','HYBRID_SURVEY')) OR
        (type = 'AERIAL' AND service_method = 'UAV_AERIAL'));
ALTER TABLE service_order ADD COLUMN flight_eligible boolean GENERATED ALWAYS AS
    (type = 'AERIAL' OR (type = 'SURVEY' AND service_method IS DISTINCT FROM 'GROUND_SURVEY')) STORED;
