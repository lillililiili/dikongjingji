-- 2026-12-02（租赁 V002，docs/delivery/问题关闭记录.md R-21）：确认报价后 30 分钟没付款，只关这一次付款，不把询价单卡死。
-- 关闭时报价还在有效期内：询价单回到待确认（QUOTED），客户再确认一次就生成新的租赁订单和交易订单；
-- 报价已过期：询价单改成报价已过期（EXPIRED），商家重新报价即可，客户不用重新填单。
-- 一张询价单因此可能有多张租赁订单，但同时只能有一张没关闭的。
ALTER TABLE rental_order DROP CONSTRAINT rental_order_inquiry_id_key;
CREATE UNIQUE INDEX uq_rental_order_live_inquiry ON rental_order (inquiry_id) WHERE status <> 'CLOSED';

ALTER TABLE rental_event DROP CONSTRAINT rental_event_event_type_check;
ALTER TABLE rental_event ADD CONSTRAINT rental_event_event_type_check
    CHECK (event_type IN ('SUBMITTED', 'QUOTED', 'QUOTE_REVISED', 'DECLINED', 'CLOSED', 'CLOSED_NO_QUOTE',
                          'QUOTE_EXPIRED', 'CONFIRMED', 'PAYMENT_CONFIRMED', 'PAYMENT_CLOSED',
                          'LATE_PAYMENT_REFUSED', 'HANDOVER_RECORDED', 'HANDOVER_CONFIRMED', 'RETURN_RECORDED',
                          'RETURN_CONFIRMED', 'CANCELLED', 'QUOTE_REOPENED'));
ALTER TABLE rental_event DROP CONSTRAINT ck_rental_event_actor;
ALTER TABLE rental_event ADD CONSTRAINT ck_rental_event_actor CHECK (
    actor_id IS NOT NULL
    OR event_type IN ('CLOSED_NO_QUOTE', 'QUOTE_EXPIRED', 'PAYMENT_CONFIRMED', 'PAYMENT_CLOSED', 'LATE_PAYMENT_REFUSED',
                      'QUOTE_REOPENED')
);
