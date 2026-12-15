-- 与 OpsImportRefKind 保持一致。改动记录覆盖所有对象，只有可按外部编号更新的对象才进入对照表。
ALTER TABLE ops_import_change
    DROP CONSTRAINT ops_import_change_ref_kind_check,
    ADD CONSTRAINT ops_import_change_ref_kind_check CHECK (ref_kind IN (
        'ORGANIZATION', 'OPERATOR', 'MERCHANT_ACCOUNT', 'PRODUCT', 'SKU', 'OFFER',
        'ACTIVITY', 'VENUE', 'VENUE_PROJECT', 'EXPERIENCE_ITEM', 'PROVIDER_PROFILE',
        'INSPECTION_SERVICE', 'PRO_SERVICE', 'ARTICLE', 'TOPIC'
    ));

ALTER TABLE ops_import_ref
    DROP CONSTRAINT ops_import_ref_ref_kind_check,
    ADD CONSTRAINT ops_import_ref_ref_kind_check CHECK (ref_kind IN (
        'PRODUCT', 'SKU', 'OFFER', 'ACTIVITY', 'VENUE', 'VENUE_PROJECT',
        'INSPECTION_SERVICE', 'PRO_SERVICE', 'ARTICLE', 'TOPIC'
    ));
