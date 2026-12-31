package com.lowaltitude.inspection.trade.infrastructure.persistence;

import java.time.Instant;
import java.util.UUID;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

public interface TradeWechatShippingMapper {
    record Task(UUID orderId, int attempts, String transactionId, String outTradeNo, String mode,
                String carrier, String tracking, String phoneSuffix, String items, String status) {}

    // 同发货或核销一起提交。支付回调、创建取货码、App 支付均不会入队。
    @Insert("""
            INSERT INTO trade_wechat_shipping (order_id, payment_id)
            SELECT o.id, p.id FROM trade_order o JOIN trade_payment p ON p.order_id = o.id
             WHERE o.id = #{id} AND o.source = 'MALL'
               AND p.channel = 'WECHAT_JSAPI' AND p.status = 'SUCCEEDED' AND p.transaction_id IS NOT NULL
               AND ((o.delivery_mode = 'EXPRESS' AND o.status = 'SHIPPED' AND o.shipped_at IS NOT NULL)
                 OR (o.delivery_mode = 'PICKUP' AND o.status = 'COMPLETED' AND o.completed_at IS NOT NULL))
            ON CONFLICT (order_id) DO NOTHING
            """)
    void enqueue(UUID id);

    // 领取只占一个短事务；超时或进程退出后按同一个微信支付单号先查后传。
    @Select(value = """
            WITH due AS (
                SELECT order_id FROM trade_wechat_shipping
                 WHERE next_attempt_at <= now()
                 ORDER BY next_attempt_at, order_id LIMIT 1 FOR UPDATE SKIP LOCKED
            ), claimed AS (
                UPDATE trade_wechat_shipping SET attempts = attempts + 1, updated_at = now(),
                    next_attempt_at = now() + interval '2 minutes'
                 WHERE order_id IN (SELECT order_id FROM due)
                 RETURNING *
            )
            SELECT c.order_id, c.attempts, p.transaction_id, p.out_trade_no, d.mode, d.carrier_name AS carrier,
                   d.tracking_no AS tracking, right(trim(d.phone), 4) AS phone_suffix,
                   (SELECT left(string_agg(l.product_name || '*' || l.quantity, '；' ORDER BY l.sort_order, l.id), 120)
                      FROM trade_order_line l WHERE l.order_id = o.id) AS items, o.status
              FROM claimed c JOIN trade_payment p ON p.id = c.payment_id
              JOIN trade_order o ON o.id = c.order_id
              JOIN trade_order_delivery d ON d.order_id = o.id
            """, affectData = true)
    Task claim();

    @Update("""
            UPDATE trade_wechat_shipping SET result = #{result}, updated_at = now(),
                   next_attempt_at = #{retry,jdbcType=TIMESTAMP_WITH_TIMEZONE}
             WHERE order_id = #{task.orderId} AND attempts = #{task.attempts}
            """)
    void finish(@Param("task") Task task, @Param("result") String result, @Param("retry") Instant retry);
}
