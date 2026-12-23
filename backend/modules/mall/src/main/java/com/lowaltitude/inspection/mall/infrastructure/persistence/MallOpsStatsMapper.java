package com.lowaltitude.inspection.mall.infrastructure.persistence;

import java.util.List;

import com.lowaltitude.inspection.identity.domain.OpsOrganizationEntry;
import com.lowaltitude.inspection.identity.domain.OpsStatsExclusion;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 运营端首页“经营概览”（契约 contracts/openapi-ops-dashboard.yaml）里商城的汇总数和机构统计键。
 * 时间区间都是 [from, to)。
 * excluded 是不计入的账号和机构（{@link OpsStatsExclusion}）；待处理的数不排除。
 */
public interface MallOpsStatsMapper {

    /** 在售商品、在售商家、商家入驻使用同一范围的有效报价。 */
    String ACTIVE_OFFERS = """
            FROM mall_product p
            JOIN mall_sku s ON s.product_id = p.id
            JOIN mall_offer o ON o.sku_id = s.id
            WHERE p.status = 'PUBLISHED'
              AND s.status = 'ACTIVE'
              AND o.status = 'ACTIVE'
              AND o.merchant_id <> ALL (CAST(#{excluded.organizationArray} AS uuid[]))
            """;

    @Select("SELECT COUNT(DISTINCT p.id) " + ACTIVE_OFFERS)
    long products(@Param("excluded") OpsStatsExclusion excluded);

    /** 有在售报价的商家。 */
    @Select("SELECT COUNT(DISTINCT o.merchant_id) " + ACTIVE_OFFERS)
    long sellingMerchants(@Param("excluded") OpsStatsExclusion excluded);

    /** 商家资料表只存审核通过的版本。取首次通过建档与当前有效报价创建时间中的最早者。 */
    @Select("""
            SELECT organization_id, (MIN(created_at) AT TIME ZONE 'Asia/Shanghai')::date AS entry_date
            FROM (
                SELECT organization_id, created_at FROM mall_merchant_profile
                WHERE organization_id <> ALL (CAST(#{excluded.organizationArray} AS uuid[]))
                UNION ALL
                SELECT o.merchant_id, o.created_at
            """ + ACTIVE_OFFERS + """
            ) evidence
            GROUP BY organization_id
            """)
    List<OpsOrganizationEntry> entries(@Param("excluded") OpsStatsExclusion excluded);

    /** 待审的商家资料。 */
    @Select("""
            SELECT COUNT(*) FROM mall_merchant_profile_submission WHERE status = 'SUBMITTED'
            """)
    long pendingMerchantProfiles();
}
