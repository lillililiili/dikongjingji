package com.lowaltitude.inspection.proservice.infrastructure.persistence;

import java.util.List;

import com.lowaltitude.inspection.identity.domain.OpsOrganizationEntry;
import com.lowaltitude.inspection.identity.domain.OpsStatsExclusion;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 运营端首页“经营概览”（契约 contracts/openapi-ops-dashboard.yaml）里专业服务的汇总数和机构统计键。
 * 时间区间都是 [from, to)。
 * excluded 是不计入的账号和机构（{@link OpsStatsExclusion}）；待处理的数不排除。
 */
public interface ProServiceOpsStatsMapper {

    /** 上架的专业服务，不含示例。 */
    @Select("""
            SELECT COUNT(*) FROM pro_service
            WHERE status = 'PUBLISHED'
              AND NOT sample
              AND provider_id <> ALL (CAST(#{excluded.organizationArray} AS uuid[]))
            """)
    long services(@Param("excluded") OpsStatsExclusion excluded);

    /** 新一版资料待审或被驳回时，上一次已通过的版本仍生效。审核时间取首次通过记录。 */
    @Select("""
            SELECT provider_id AS organization_id,
                   (MIN(entry_at) AT TIME ZONE 'Asia/Shanghai')::date AS entry_date
            FROM (
                SELECT s.provider_id, s.created_at AS entry_at
                FROM pro_service s
                WHERE s.status = 'PUBLISHED' AND NOT s.sample
                  AND EXISTS (SELECT 1 FROM pro_service_city c
                              WHERE c.service_id = s.id AND c.status = 'ACTIVE')
                UNION ALL
                SELECT p.provider_id, COALESCE(h.changed_at, CASE WHEN p.status = 'APPROVED' THEN p.reviewed_at END)
                FROM pro_provider_profile p
                LEFT JOIN pro_provider_profile_change h ON h.provider_id = p.provider_id AND h.action = 'APPROVE'
                WHERE p.published_legal_entity IS NOT NULL
            ) evidence
            WHERE provider_id <> ALL (CAST(#{excluded.organizationArray} AS uuid[]))
            GROUP BY provider_id
            """)
    List<OpsOrganizationEntry> entries(@Param("excluded") OpsStatsExclusion excluded);

    /** 待审的服务商资料。 */
    @Select("""
            SELECT COUNT(*) FROM pro_provider_profile WHERE status = 'PENDING'
            """)
    long pendingProviderProfiles();
}
