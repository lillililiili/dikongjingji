-- V2 选购。仅新字段承载归档状态，原有商品、供给、订单、库存和售后不改状态。
ALTER TABLE mall_product
    ADD COLUMN brand varchar(80),
    ADD COLUMN model varchar(100),
    ADD COLUMN scenes varchar[] NOT NULL DEFAULT '{}'::varchar[],
    ADD COLUMN ops_archived_at timestamptz,
    ADD COLUMN ops_archive_reason varchar(200),
    ADD CONSTRAINT mall_product_scene_options CHECK (
        (category <> 'PARTS' OR cardinality(scenes) = 0) AND cardinality(scenes) <= 8 AND scenes <@ ARRAY[
            '旅行航拍','工业巡检','教育实训','地理测绘','农业植保','科研开发','商业服务','家庭陪伴'
        ]::varchar[]
    ),
    ADD CONSTRAINT mall_product_archive_pair CHECK ((ops_archived_at IS NULL) = (ops_archive_reason IS NULL));

ALTER TABLE mall_product_spec
    ADD COLUMN unit varchar(16),
    ADD COLUMN comparable boolean NOT NULL DEFAULT true;

-- 只承接原参数中唯一明确的品牌和型号。保留原参数，不从标题、别名或卖点推测。
WITH legacy AS (
    SELECT product_id,
           CASE WHEN count(DISTINCT btrim(value)) FILTER (WHERE label = '品牌') = 1
                THEN min(btrim(value)) FILTER (WHERE label = '品牌') END AS brand,
           CASE WHEN count(DISTINCT btrim(value)) FILTER (WHERE label = '型号') = 1
                THEN min(btrim(value)) FILTER (WHERE label = '型号') END AS model
    FROM mall_product_spec
    WHERE status = 'ACTIVE' AND label IN ('品牌', '型号')
    GROUP BY product_id
)
UPDATE mall_product p
SET brand = CASE WHEN length(l.brand) <= 80 THEN nullif(l.brand, '') END,
    model = CASE WHEN length(l.model) <= 100 THEN nullif(l.model, '') END
FROM legacy l
WHERE l.product_id = p.id;

CREATE INDEX idx_mall_product_selection_brand ON mall_product (brand, category)
    WHERE status = 'PUBLISHED' AND brand IS NOT NULL;
CREATE INDEX idx_mall_product_scenes ON mall_product USING gin(scenes) WHERE status = 'PUBLISHED';
CREATE INDEX idx_mall_product_archived ON mall_product (updated_at DESC, id DESC)
    WHERE ops_archived_at IS NOT NULL AND status <> 'DELETED';
CREATE INDEX idx_mall_product_select_spec ON mall_product_spec (product_id, label)
    WHERE status = 'ACTIVE' AND comparable;

ALTER TABLE mall_catalog_operation DROP CONSTRAINT mall_catalog_operation_action_check;
ALTER TABLE mall_catalog_operation ADD CONSTRAINT mall_catalog_operation_action_check CHECK (action IN (
    'PRODUCT_CREATE', 'PRODUCT_UPDATE', 'PRODUCT_PUBLISH', 'PRODUCT_UNPUBLISH', 'PRODUCT_DELETE',
    'PRODUCT_ARCHIVE', 'PRODUCT_RESTORE',
    'SKU_CREATE', 'SKU_UPDATE', 'SKU_DELETE',
    'OFFER_CREATE', 'OFFER_UPDATE', 'OFFER_PRICE_CHANGE', 'OFFER_ACTIVATE', 'OFFER_DEACTIVATE', 'OFFER_DELETE',
    'IMPORT'));
