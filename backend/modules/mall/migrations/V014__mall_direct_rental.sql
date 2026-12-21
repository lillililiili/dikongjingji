-- 按商家、规格、城市分别配置，原有租赁仍需商家报价。
ALTER TABLE mall_offer ADD COLUMN rental_mode varchar(12) NOT NULL DEFAULT 'INQUIRY'
    CHECK (rental_mode IN ('INQUIRY', 'DIRECT'));
ALTER TABLE mall_offer ADD CONSTRAINT ck_mall_direct_rental CHECK (
    rental_mode <> 'DIRECT' OR (
        price_unit = 'DAY' AND price_amount_minor IS NOT NULL AND price_amount_minor > 0
        AND stock_quantity IS NOT NULL AND stock_quantity >= 0 AND shipping_fee_minor = 0
    )
);
COMMENT ON COLUMN mall_offer.rental_mode IS '仅租赁商品使用。DIRECT 按天计费，stock_quantity 为此供给每日可租总台数，交接费已含';
