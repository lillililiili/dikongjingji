package com.lowaltitude.inspection.rental.infrastructure.persistence;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

public interface RentalReturnMapper {
    record Pickup(UUID orderId, UUID id, OffsetDateTime requestedAt, OffsetDateTime pickupAt,
                  OffsetDateTime confirmedAt, OffsetDateTime firstRequestedAt) {}

    @Select("""
            <script>
            SELECT a.order_id, a.id, a.requested_at, a.pickup_at, a.confirmed_at,
                   (SELECT min(h.requested_at) FROM rental_return_appointment h WHERE h.order_id=a.order_id)
                       AS first_requested_at
              FROM rental_return_appointment a
             WHERE a.superseded_at IS NULL AND a.order_id IN
                <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
            </script>
            """)
    List<Pickup> appointments(@Param("ids") List<UUID> ids);

    @Update("""
            UPDATE rental_return_appointment SET superseded_at=#{now}
             WHERE id=#{id} AND superseded_at IS NULL
            """)
    int supersede(@Param("id") UUID id, @Param("now") OffsetDateTime now);

    @Insert("""
            INSERT INTO rental_return_appointment(id,order_id,requested_by,requested_at,pickup_at)
            VALUES(#{id},#{orderId},#{actor},#{now},#{pickupAt})
            """)
    void book(@Param("id") UUID id, @Param("orderId") UUID orderId, @Param("actor") UUID actor,
              @Param("now") OffsetDateTime now, @Param("pickupAt") OffsetDateTime pickupAt);

    @Update("""
            UPDATE rental_return_appointment SET confirmed_by=#{actor},confirmed_at=#{now}
             WHERE id=#{id} AND confirmed_at IS NULL AND superseded_at IS NULL
            """)
    int confirm(@Param("id") UUID id, @Param("actor") UUID actor, @Param("now") OffsetDateTime now);

    // 列表和工作台复用同一组条件。预约确认是一项独立待办，取回日可早于合同到期日。
    String TASKS = """
            SELECT o.id, c.end_date, a.pickup_at,
                   a.confirmed_at IS NULL AND a.pickup_at > CURRENT_TIMESTAMP AS requested,
                   CASE WHEN c.end_date < #{today} THEN 'OVERDUE'
                        WHEN c.return_mode='COLLECT' AND (c.end_date = #{today}
                          OR (a.pickup_at AT TIME ZONE 'Asia/Shanghai')::date <= #{today}) THEN 'COLLECT'
                        WHEN c.end_date = #{today} THEN 'STORE'
                        WHEN least(c.end_date, (a.pickup_at AT TIME ZONE 'Asia/Shanghai')::date)
                             <= CAST(#{today} AS date) + 2 THEN 'UPCOMING'
                   END AS task
              FROM rental_order o JOIN rental_contract c ON c.order_id=o.id
              LEFT JOIN rental_return_appointment a ON a.order_id=o.id AND a.superseded_at IS NULL
             WHERE o.merchant_id=#{merchantId} AND o.status='IN_USE'
            """;
    String FILTER = " JOIN (" + TASKS + ") t ON t.id=o.id WHERE (t.task=#{task} OR (#{task}='REQUESTED' AND t.requested)) ";

    @Select("SELECT count(*) FROM rental_order o " + FILTER)
    long count(@Param("merchantId") UUID merchantId, @Param("today") LocalDate today, @Param("task") String task);

    @Select(RentalMapper.ORDER_COLUMNS + FILTER + """
            ORDER BY least(t.end_date, (t.pickup_at AT TIME ZONE 'Asia/Shanghai')::date),
                     t.pickup_at NULLS LAST, t.id LIMIT #{limit} OFFSET #{offset}
            """)
    List<RentalMapper.OrderRow> orders(@Param("merchantId") UUID merchantId, @Param("today") LocalDate today,
            @Param("task") String task, @Param("limit") int limit, @Param("offset") int offset);

    // 只取当前阶段，服务重启不补发旧阶段。锁住订单，与归还录入串行。
    @Select("""
            SELECT o.id FROM rental_order o JOIN rental_contract c ON o.id=c.order_id
             WHERE o.status='IN_USE' AND c.end_date <= CAST(#{today} AS date)+2
               AND NOT EXISTS (SELECT 1 FROM rental_return_reminder r WHERE r.order_id=o.id
                  AND r.phase = CASE c.end_date - CAST(#{today} AS date)
                    WHEN 2 THEN 'TWO_DAYS' WHEN 1 THEN 'TOMORROW' WHEN 0 THEN 'TODAY' ELSE 'OVERDUE' END)
             ORDER BY c.end_date, o.id LIMIT 100 FOR UPDATE OF o SKIP LOCKED
            """)
    List<UUID> due(@Param("today") LocalDate today);

    @Insert("""
            INSERT INTO rental_return_reminder(order_id,phase,sent_at) VALUES (#{id},#{phase},#{now})
            ON CONFLICT DO NOTHING
            """)
    int markSent(@Param("id") UUID id, @Param("phase") String phase, @Param("now") OffsetDateTime now);
}
