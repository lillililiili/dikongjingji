-- 直接租赁在同一事务内生成需求与单价快照，用于合同、幂等和履约，不产生待报价任务。
ALTER TABLE rental_inquiry ADD COLUMN direct boolean NOT NULL DEFAULT false;
ALTER TABLE rental_quote ALTER COLUMN quoted_by DROP NOT NULL;
COMMENT ON COLUMN rental_quote.quoted_by IS '商家报价操作员；直接租赁取上架日租金，系统生成的单价快照为 NULL';
CREATE INDEX idx_rental_inquiry_schedule ON rental_inquiry (offer_id, id) WHERE status = 'CONFIRMED';
