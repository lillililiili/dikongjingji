ALTER TABLE demand DROP CONSTRAINT ck_demand_source_service;
ALTER TABLE demand ADD CONSTRAINT ck_demand_source_service CHECK (
    num_nonnulls(source_service_id, source_service_title, source_provider_id, source_provider_name) = 0
    OR (num_nonnulls(source_service_id, source_service_title, source_provider_id, source_provider_name) = 4
        AND quote_scope = 'INVITE')
);
