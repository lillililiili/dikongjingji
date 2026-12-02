-- 2026-12-02（交易 V014）三处状态机收尾（docs/delivery/问题关闭记录.md R-18、R-20）：
-- 1. 业务来源的订单（报名、到馆、租赁、巡检、专业服务、课程）付款后一直停在已付款，买过服务的人注销不了账号。
--    业务单完结时由业务模块经 TradeSourceOrders.complete 标为已完成（原因 SOURCE_COMPLETE）；
--    场次结束、课程过了退款期这类“自然完结”由业务模块写 complete_after，定时任务到点标为已完成（原因 AUTO_COMPLETE）。
-- 2. 售后退货验收时商家可以勾“商品损坏报废”（restock = false）：退款到账后商城不把这批货加回可售数。旧售后单按能回库算。
ALTER TABLE trade_order ADD COLUMN complete_after timestamptz;
COMMENT ON COLUMN trade_order.complete_after IS '业务来源订单的自然完结时间：过了它还是已付款就自动标为已完成；商城订单为空';

CREATE INDEX idx_trade_order_complete_due
    ON trade_order (complete_after)
    WHERE complete_after IS NOT NULL AND status = 'PAID';

ALTER TABLE trade_state_transition DROP CONSTRAINT trade_state_transition_cause_check;
ALTER TABLE trade_state_transition ADD CONSTRAINT trade_state_transition_cause_check
    CHECK (cause IN ('SUBMIT', 'PAYMENT_NOTIFIED', 'PAYMENT_QUERIED', 'BUYER_CANCEL', 'TIMEOUT',
                     'SHIPMENT', 'PICKUP', 'RECEIPT', 'AUTO_RECEIPT', 'REFUND_NOTIFIED',
                     'REFUND_QUERIED', 'MERCHANT_REFUND', 'REFUND_REJECTED', 'SOURCE_REFUND',
                     'SOURCE_COMPLETE', 'AUTO_COMPLETE'));

ALTER TABLE trade_aftersale ADD COLUMN restock boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN trade_aftersale.restock IS '退货验收时商家是否让寄回的商品回到可售库存；勾了“商品损坏报废”为 false';
