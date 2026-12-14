-- 2026-12-11：支持已停用商品规格、已停用在售供给的软删除（保留历史订单、询价与库存记录关联），并允许软删后重建同规格同城市供给。
ALTER TABLE mall_sku DROP CONSTRAINT IF EXISTS mall_sku_status_check;
ALTER TABLE mall_sku ADD CONSTRAINT mall_sku_status_check
    CHECK (status IN ('ACTIVE', 'DISABLED', 'DELETED'));

ALTER TABLE mall_offer DROP CONSTRAINT IF EXISTS mall_offer_status_check;
ALTER TABLE mall_offer ADD CONSTRAINT mall_offer_status_check
    CHECK (status IN ('ACTIVE', 'DISABLED', 'DELETED'));

DROP INDEX IF EXISTS uq_mall_offer_sku_merchant_city;
CREATE UNIQUE INDEX uq_mall_offer_sku_merchant_city
    ON mall_offer (sku_id, merchant_id, COALESCE(city_code, '*'))
    WHERE status <> 'DELETED';

ALTER TABLE mall_catalog_operation DROP CONSTRAINT IF EXISTS mall_catalog_operation_action_check;
ALTER TABLE mall_catalog_operation ADD CONSTRAINT mall_catalog_operation_action_check CHECK (action IN (
    'PRODUCT_CREATE', 'PRODUCT_UPDATE', 'PRODUCT_PUBLISH', 'PRODUCT_UNPUBLISH', 'PRODUCT_DELETE',
    'SKU_CREATE', 'SKU_UPDATE', 'SKU_DELETE',
    'OFFER_CREATE', 'OFFER_UPDATE', 'OFFER_PRICE_CHANGE', 'OFFER_ACTIVATE', 'OFFER_DEACTIVATE', 'OFFER_DELETE',
    'IMPORT'));
