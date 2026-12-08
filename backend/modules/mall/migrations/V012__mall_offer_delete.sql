-- 平台运营删除未使用的停用供给（2026-12-08，契约 contracts/openapi-ops-catalog.yaml 1.6.0）。
-- 只放宽操作记录约束，不改已有数据。

ALTER TABLE mall_catalog_operation DROP CONSTRAINT mall_catalog_operation_action_check;
ALTER TABLE mall_catalog_operation ADD CONSTRAINT mall_catalog_operation_action_check CHECK (action IN (
    'PRODUCT_CREATE', 'PRODUCT_UPDATE', 'PRODUCT_PUBLISH', 'PRODUCT_UNPUBLISH', 'PRODUCT_DELETE', 'SKU_CREATE',
    'SKU_UPDATE', 'OFFER_CREATE', 'OFFER_UPDATE', 'OFFER_PRICE_CHANGE', 'OFFER_ACTIVATE', 'OFFER_DEACTIVATE',
    'OFFER_DELETE', 'IMPORT'));
