-- 旧 course_bundle 仅留档。匹配同一开课机构的供给，绝不向同款其他商家扩散。
CREATE TABLE course_bundle_offer (
    offer_id uuid NOT NULL,
    course_id uuid NOT NULL REFERENCES course(id) ON DELETE CASCADE,
    sort_order integer NOT NULL,
    PRIMARY KEY (offer_id, course_id)
);
CREATE INDEX idx_course_bundle_offer_course ON course_bundle_offer(course_id);

INSERT INTO course_bundle_offer(offer_id, course_id, sort_order)
SELECT o.id, c.id, row_number() OVER (PARTITION BY o.id ORDER BY b.created_at, c.id)
FROM course_bundle b
JOIN course c ON c.id = b.course_id AND c.deleted_at IS NULL AND c.delivery_mode = 'ONLINE'
JOIN mall_product p ON p.id = b.product_id AND p.sale_mode IN ('BUY','INQUIRY') AND p.status != 'DELETED'
JOIN mall_sku s ON s.product_id = p.id AND s.status != 'DELETED'
JOIN mall_offer o ON o.sku_id = s.id AND o.merchant_id = c.organization_id AND o.status != 'DELETED'
WHERE c.status IN ('LISTED','UNLISTED');

-- 详情和下单使用相同的可赠范围。已下架的课程仍可履行下架前订单。
CREATE VIEW course_available_offer_gift AS
SELECT o.id AS offer_id, s.product_id, o.merchant_id, c.id AS course_id, c.title,
       c.price_amount_minor, c.validity_days, b.sort_order
FROM course_bundle_offer b
JOIN mall_offer o ON o.id = b.offer_id AND o.status = 'ACTIVE'
JOIN mall_sku s ON s.id = o.sku_id AND s.status = 'ACTIVE'
JOIN mall_product p ON p.id = s.product_id AND p.sale_mode IN ('BUY','INQUIRY') AND p.status = 'PUBLISHED'
JOIN course c ON c.id = b.course_id AND c.organization_id = o.merchant_id
JOIN identity_organization org ON org.id = o.merchant_id AND NOT org.listing_suspended
WHERE c.deleted_at IS NULL AND c.delivery_mode = 'ONLINE' AND c.status = 'LISTED';

-- 订单提交后再调整供给，不改变已承诺的赠课。没有快照即无赠课，不回退到商品级关系。
CREATE TABLE course_bundle_order (
    order_id uuid NOT NULL REFERENCES trade_order(id) ON DELETE CASCADE,
    offer_id uuid NOT NULL,
    course_id uuid NOT NULL REFERENCES course(id) ON DELETE RESTRICT,
    PRIMARY KEY (order_id, offer_id, course_id)
);
CREATE INDEX idx_course_bundle_order_course ON course_bundle_order(course_id);
INSERT INTO course_bundle_order(order_id, offer_id, course_id)
SELECT DISTINCT t.id, l.offer_id, c.id
FROM trade_order t
JOIN trade_order_line l ON l.order_id = t.id
JOIN course_bundle b ON b.product_id = l.product_id
JOIN course c ON c.id = b.course_id AND c.organization_id = t.merchant_id
WHERE t.source = 'MALL' AND t.status NOT IN ('CLOSED','COMPLETED','REFUNDED')
  AND c.status IN ('LISTED','UNLISTED') AND c.delivery_mode = 'ONLINE' AND c.deleted_at IS NULL;
