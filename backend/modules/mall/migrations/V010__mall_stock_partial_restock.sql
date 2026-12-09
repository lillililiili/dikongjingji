-- V010：支持同一笔订单分多次退货按件累加回补库存，并在数据库层兜底累计回补不超过原购买件数。
ALTER TABLE mall_stock_hold
    ADD COLUMN restocked_quantity integer NOT NULL DEFAULT 0;

UPDATE mall_stock_hold
SET restocked_quantity = quantity
WHERE status = 'RESTOCKED';

ALTER TABLE mall_stock_hold
    ADD CONSTRAINT ck_mall_stock_hold_restocked_quantity
        CHECK (restocked_quantity >= 0 AND restocked_quantity <= quantity);

COMMENT ON COLUMN mall_stock_hold.restocked_quantity IS '该订单供给行累计已回补可售库存件数（上限严格不超过原购买预占数 quantity）';
