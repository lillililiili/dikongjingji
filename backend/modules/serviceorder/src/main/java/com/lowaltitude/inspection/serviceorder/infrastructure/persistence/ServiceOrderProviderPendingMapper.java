package com.lowaltitude.inspection.serviceorder.infrastructure.persistence;

import java.util.UUID;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 机构工作台（PROVIDER_OPERATOR）在通用服务订单模块下的待出方案、待开工、待整改汇总数。
 */
public interface ServiceOrderProviderPendingMapper {

    record PendingRow(long awaitingPlan, long awaitingStart, long rework) {
    }

    @Select("""
            SELECT COUNT(*) FILTER (WHERE status = 'AWAITING_PLAN') AS awaiting_plan,
                   COUNT(*) FILTER (WHERE status = 'AWAITING_START') AS awaiting_start,
                   COUNT(*) FILTER (WHERE status = 'REWORK') AS rework
            FROM service_order
            WHERE provider_id = #{providerId}
              AND status IN ('AWAITING_PLAN', 'AWAITING_START', 'REWORK')
            """)
    PendingRow countPendingOrders(@Param("providerId") UUID providerId);
}
