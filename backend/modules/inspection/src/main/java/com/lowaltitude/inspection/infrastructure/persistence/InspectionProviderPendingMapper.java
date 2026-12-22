package com.lowaltitude.inspection.infrastructure.persistence;

import java.util.UUID;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 机构工作台（PROVIDER_OPERATOR）在巡检模块下的待出方案及履约中待处理（待排期、客户改期申请、退回整改）预约汇总数。
 * 阶段推导与 {@link ReservationPersistenceMapper#RESERVATION_STAGE_PROJECTION} 保持一致，确保计数与工作台列表筛选完全对齐。
 */
public interface InspectionProviderPendingMapper {

    record PendingRow(long awaitingPlan, long inProgressTodo) {
    }

    @Select("""
            WITH projected AS (
                SELECT r.id,
                       o.id AS service_order_id,
                       o.status AS service_order_status,
                       CASE
                           WHEN r.status = 'CANCELLED' OR o.status = 'CANCELLED' THEN 'CANCELLED'
                           WHEN o.status = 'ACCEPTED' AND NOT EXISTS (
                               SELECT 1
                               FROM inspection_order_payment_node node
                               WHERE node.service_order_id = o.id
                                 AND o.payment_mode = 'NODES'
                                 AND node.paid_at IS NULL
                           ) THEN 'COMPLETED'
                           WHEN EXISTS (
                               SELECT 1
                               FROM inspection_service_visit visit
                               WHERE visit.service_order_id = o.id
                                 AND visit.status = 'DELIVERED'
                           ) THEN 'AWAITING_ACCEPTANCE'
                           WHEN o.id IS NOT NULL THEN 'IN_PROGRESS'
                           WHEN p.status = 'PUBLISHED' THEN 'AWAITING_CONFIRMATION'
                           ELSE 'AWAITING_PLAN'
                       END AS stage
                FROM inspection_reservation r
                LEFT JOIN LATERAL (
                    SELECT current_plan.id, current_plan.status
                    FROM inspection_service_plan current_plan
                    WHERE current_plan.reservation_id = r.id
                      AND current_plan.status IN ('PUBLISHED', 'CONFIRMED')
                    ORDER BY current_plan.plan_version DESC
                    LIMIT 1
                ) p ON true
                LEFT JOIN inspection_service_order o ON o.reservation_id = r.id
                WHERE r.provider_id = #{providerId}
                  AND r.service_id IS NOT NULL
            )
            SELECT COUNT(*) FILTER (WHERE stage = 'AWAITING_PLAN') AS awaiting_plan,
                   COUNT(*) FILTER (
                       WHERE stage = 'IN_PROGRESS'
                         AND service_order_status IN ('ARRANGING', 'IN_PROGRESS')
                         AND (
                             EXISTS (
                                 SELECT 1 FROM inspection_service_visit v
                                 WHERE v.service_order_id = projected.service_order_id
                                   AND v.status IN ('PENDING_SCHEDULE', 'REWORK')
                             )
                             OR EXISTS (
                                 SELECT 1 FROM inspection_visit_reschedule c
                                 WHERE c.service_order_id = projected.service_order_id
                                   AND c.status = 'REQUESTED'
                             )
                         )
                   ) AS in_progress_todo
            FROM projected
            """)
    PendingRow countPendingReservations(@Param("providerId") UUID providerId);
}
