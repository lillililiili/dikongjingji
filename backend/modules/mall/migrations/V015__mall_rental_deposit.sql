ALTER TABLE mall_offer ADD COLUMN rental_deposit_minor bigint
    CHECK (rental_deposit_minor BETWEEN 0 AND 10000000000);
COMMENT ON COLUMN mall_offer.rental_deposit_minor IS '租赁供给每台线下押金（分），NULL 未约定，0 免押，不计入线上应付金额';
