package com.lowaltitude.inspection.trade.infrastructure.persistence;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.trade.application.TradeLogistics.Event;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Stage;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Sync;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

public interface TradeLogisticsMapper {
    record Shipment(UUID orderId, String carrierName, String trackingNo) {}
    record Task(UUID orderId, UUID subscriptionId, UUID salt, String carrierCode, String trackingNo,
                String phoneSuffix, int attempts, Sync sync) {}
    record Latest(UUID orderId, Sync sync, Instant syncedAt, UUID id, Stage stage, String description, Instant occurredAt) {}

    @Select("""
            SELECT d.order_id, d.carrier_name, d.tracking_no
              FROM trade_order_delivery d JOIN trade_order o ON o.id = d.order_id
             WHERE d.order_id = #{id} AND o.source = 'MALL' AND d.mode = 'EXPRESS'
               AND o.shipped_at IS NOT NULL AND d.tracking_no IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM trade_logistics l WHERE l.order_id = d.order_id)
            """)
    Shipment unregistered(UUID id);

    @Insert("""
            INSERT INTO trade_logistics (order_id, subscription_id, salt, carrier_code, sync, next_attempt_at)
            VALUES (#{id}, #{subscription}, #{salt}, #{code}, 'PENDING', now())
            ON CONFLICT (order_id) DO NOTHING
            """)
    void enqueue(@Param("id") UUID id, @Param("subscription") UUID subscription,
                 @Param("salt") UUID salt, @Param("code") String code);

    String TASK = """
            SELECT l.order_id, l.subscription_id, l.salt, l.carrier_code, d.tracking_no,
                   CASE WHEN l.carrier_code IN ('shunfeng','zhongtong') THEN right(trim(d.phone), 4) END,
                   l.attempts, l.sync
            """;

    /** 原子领取，进程退出一分钟后可重试。提交事务后再做 HTTP 调用。 */
    @Select(value = """
            <script>
            WITH due AS (
                SELECT order_id FROM trade_logistics
                 WHERE next_attempt_at &lt;= now() AND order_id IN
                 <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
                 ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED
            ), claimed AS (
                UPDATE trade_logistics SET attempts = attempts + 1, next_attempt_at = now() + interval '1 minute'
                 WHERE order_id IN (SELECT order_id FROM due)
                 RETURNING *
            )
            """ + TASK + """
              FROM claimed l JOIN trade_order_delivery d ON d.order_id = l.order_id
            </script>
            """, affectData = true)
    Task claim(@Param("ids") java.util.Set<UUID> ids);

    @Update("""
            UPDATE trade_logistics SET sync = #{sync}, next_attempt_at = #{retry,jdbcType=TIMESTAMP_WITH_TIMEZONE}
             WHERE order_id = #{task.orderId} AND attempts = #{task.attempts}
               AND sync IN ('PENDING','FAILED') AND next_attempt_at IS NOT NULL
            """)
    void dispatched(@Param("task") Task task, @Param("sync") Sync sync, @Param("retry") Instant retry);

    @Select(TASK + """
              FROM trade_logistics l JOIN trade_order_delivery d ON d.order_id = l.order_id
             WHERE l.subscription_id = #{id} AND l.attempts > 0 FOR UPDATE OF l
            """)
    Task lock(UUID id);

    @Insert("""
            INSERT INTO trade_logistics_event(id, order_id, occurred_at, stage, description, priority)
            VALUES (#{event.id}, #{id}, #{event.occurredAt}, #{event.stage}, #{event.description}, #{priority})
            ON CONFLICT (id) DO NOTHING
            """)
    int append(@Param("id") UUID id, @Param("event") Event event, @Param("priority") int priority);

    @Update("""
            UPDATE trade_logistics SET sync = #{sync}, synced_at = now(), next_attempt_at = NULL
             WHERE order_id = #{id}
            """)
    void received(@Param("id") UUID id, @Param("sync") Sync sync);

    @Select("""
            <script>
              SELECT l.order_id, l.sync, l.synced_at, e.id, e.stage, e.description, e.occurred_at
                FROM trade_logistics l LEFT JOIN LATERAL (
                    SELECT id, stage, description, occurred_at FROM trade_logistics_event
                     WHERE order_id = l.order_id ORDER BY occurred_at DESC, priority DESC, id LIMIT 1
                ) e ON true
               WHERE l.order_id IN
               <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
            </script>
            """)
    List<Latest> latest(@Param("ids") List<UUID> ids);

    @Select("""
            SELECT id, stage, description, occurred_at FROM trade_logistics_event
             WHERE order_id = #{id} ORDER BY occurred_at DESC, priority DESC, id
            """)
    List<Event> events(UUID id);
}
