-- 2026-12-07（RSK-M09 方案二）：商城标价供给（购买、租赁）的单价必须大于 0（至少 1 分，即 0.01 元），与交易模块 V001 的 > 0 约束对齐。
-- 询价供给与暂未定价的停用草稿供给仍允许存 NULL。
-- 先把存量 0 元供给停用并清为未定价草稿；若已上架商品因此没有任何启用的有效供给，自动退回已下架（OFFLINE）。
UPDATE mall_offer
SET status = 'DISABLED',
    price_amount_minor = NULL,
    version = version + 1,
    updated_at = now()
WHERE price_amount_minor <= 0;

UPDATE mall_product p
SET status = 'OFFLINE',
    version = version + 1,
    updated_at = now()
WHERE p.status = 'PUBLISHED'
  AND NOT EXISTS (
      SELECT 1
      FROM mall_sku s
      JOIN mall_offer o ON o.sku_id = s.id
      WHERE s.product_id = p.id
        AND s.status = 'ACTIVE'
        AND o.status = 'ACTIVE'
  );

ALTER TABLE mall_offer
    DROP CONSTRAINT IF EXISTS mall_offer_price_amount_minor_check;

ALTER TABLE mall_offer
    ADD CONSTRAINT mall_offer_price_amount_minor_check CHECK (price_amount_minor > 0);
