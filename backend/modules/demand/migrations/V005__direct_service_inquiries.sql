-- 已提交的询价保留当时的服务与接收机构，目录调整不影响历史单据。
ALTER TABLE demand
    ADD COLUMN source_service_id uuid,
    ADD COLUMN source_service_title varchar(40),
    ADD COLUMN source_provider_id uuid,
    ADD COLUMN source_provider_name varchar(160),
    ADD CONSTRAINT ck_demand_source_service CHECK (
        num_nonnulls(source_service_id, source_service_title, source_provider_id, source_provider_name) = 0
        OR (num_nonnulls(source_service_id, source_service_title, source_provider_id, source_provider_name) = 4
            AND type <> 'INSPECTION' AND quote_scope = 'INVITE')
    );
