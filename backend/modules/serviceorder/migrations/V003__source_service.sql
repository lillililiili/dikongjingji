-- 服务名称和机构使用订单已有的 title、provider_id、provider_name 快照。
ALTER TABLE service_order ADD COLUMN source_service_id uuid;
