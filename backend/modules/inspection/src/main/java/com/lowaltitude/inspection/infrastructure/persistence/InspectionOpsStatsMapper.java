package com.lowaltitude.inspection.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.OpsOrganizationEntry;
import com.lowaltitude.inspection.identity.domain.OpsStatsExclusion;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 运营端首页“经营概览”（契约 contracts/openapi-ops-dashboard.yaml）里巡检的汇总数和机构统计键。
 * 时间区间都是 [from, to)。
 * excluded 是不计入的账号和机构（{@link OpsStatsExclusion}）。
 */
public interface InspectionOpsStatsMapper {

    /** 上架的巡检服务。 */
    @Select("""
            SELECT COUNT(*) FROM inspection_service
            WHERE status = 'ACTIVE'
              AND provider_id <> ALL (CAST(#{excluded.organizationArray} AS uuid[]))
            """)
    long services(@Param("excluded") OpsStatsExclusion excluded);

    /** 只取仍有有效覆盖城市的上架服务。自动开通的资料不代表提供巡检服务。 */
    @Select("""
            SELECT s.provider_id AS organization_id,
                   (MIN(s.created_at) AT TIME ZONE 'Asia/Shanghai')::date AS entry_date
            FROM inspection_service s
            WHERE s.status = 'ACTIVE'
              AND EXISTS (SELECT 1 FROM inspection_service_city c
                          WHERE c.service_id = s.id AND c.status = 'ACTIVE')
              AND s.provider_id <> ALL (CAST(#{excluded.organizationArray} AS uuid[]))
            GROUP BY s.provider_id
            """)
    List<OpsOrganizationEntry> entries(@Param("excluded") OpsStatsExclusion excluded);

    @Select("SELECT provider_id FROM inspection_provider_profile WHERE status = 'DISABLED'")
    List<UUID> disabledProviderIds();

    /** 开通城市。 */
    @Select("""
            SELECT COUNT(*) FROM platform_city WHERE service_status = 'OPEN'
            """)
    long openCities();

    /** 统计期内提交的巡检预约。 */
    @Select("""
            SELECT COUNT(*) FROM inspection_reservation
            WHERE submitted_at >= #{from}
              AND submitted_at < #{to}
              AND customer_id <> ALL (CAST(#{excluded.userArray} AS uuid[]))
              AND (customer_organization_id IS NULL
                   OR customer_organization_id <> ALL (CAST(#{excluded.organizationArray} AS uuid[])))
              AND (provider_id IS NULL
                   OR provider_id <> ALL (CAST(#{excluded.organizationArray} AS uuid[])))
            """)
    long reservations(@Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to,
                      @Param("excluded") OpsStatsExclusion excluded);
}
