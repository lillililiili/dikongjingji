package com.lowaltitude.inspection.demand.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.UUID;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 机构工作台（PROVIDER_OPERATOR）在需求模块下受客户定向邀请、处于报价期内且尚未提交有效报价的需求单数量。
 */
public interface DemandProviderPendingMapper {

    @Select("""
            SELECT COUNT(*)
            FROM demand d
            WHERE d.status IN ('OPEN', 'QUOTED')
              AND d.quote_deadline > #{now}
              AND EXISTS (
                  SELECT 1 FROM demand_invitation i
                  WHERE i.demand_id = d.id
                    AND i.provider_id = #{providerId}
              )
              AND NOT EXISTS (
                  SELECT 1 FROM demand_quote q
                  WHERE q.demand_id = d.id
                    AND q.provider_id = #{providerId}
                    AND q.status = 'ACTIVE'
              )
            """)
    long countPendingInvitedDemands(@Param("providerId") UUID providerId, @Param("now") OffsetDateTime now);
}
