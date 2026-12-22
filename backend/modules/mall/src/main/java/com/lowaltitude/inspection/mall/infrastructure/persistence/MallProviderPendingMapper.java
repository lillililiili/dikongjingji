package com.lowaltitude.inspection.mall.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.UUID;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 机构工作台（PROVIDER_OPERATOR）在商城模块下待本机构首次报价的采购询价单数量。
 */
public interface MallProviderPendingMapper {

    @Select("""
            SELECT COUNT(*)
            FROM mall_inquiry i
            JOIN mall_inquiry_invitation v ON v.inquiry_id = i.id
            WHERE v.merchant_id = #{merchantId}
              AND v.status = 'INVITED'
              AND i.status IN ('OPEN', 'QUOTED')
              AND i.quote_deadline > #{now}
            """)
    long countPendingInquiries(@Param("merchantId") UUID merchantId, @Param("now") OffsetDateTime now);
}
