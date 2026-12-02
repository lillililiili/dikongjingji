-- 2026-12-02（商城 V009，docs/delivery/问题关闭记录.md R-18）：订单实付全部退回、货还在商家手里时，成交的预占加回可售数。
-- 已成交的预占（SOLD）回补后记为 RESTOCKED，同一张订单只回补一次。
ALTER TABLE mall_stock_hold DROP CONSTRAINT mall_stock_hold_status_check;
ALTER TABLE mall_stock_hold ADD CONSTRAINT mall_stock_hold_status_check
    CHECK (status IN ('HELD', 'SOLD', 'RELEASED', 'RESTOCKED'));
