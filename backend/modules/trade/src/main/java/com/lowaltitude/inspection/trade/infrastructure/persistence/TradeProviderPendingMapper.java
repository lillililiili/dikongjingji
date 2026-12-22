package com.lowaltitude.inspection.trade.infrastructure.persistence;

import java.util.UUID;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 机构工作台（PROVIDER_OPERATOR）在交易模块下的待处理商城订单与商品售后汇总数。
 * 严格按 merchant_id 限定本机构，只做 COUNT，不读明细。
 */
public interface TradeProviderPendingMapper {

    record OrderPendingRow(long toShip, long toPickup) {
    }

    record AftersalePendingRow(long pendingReview, long returnShipped) {
    }

    @Select("""
            SELECT COUNT(*) FILTER (WHERE delivery_mode = 'EXPRESS') AS to_ship,
                   COUNT(*) FILTER (WHERE delivery_mode = 'PICKUP') AS to_pickup
            FROM trade_order
            WHERE merchant_id = #{merchantId}
              AND source = 'MALL'
              AND status = 'PAID'
            """)
    OrderPendingRow countPendingMallOrders(@Param("merchantId") UUID merchantId);

    @Select("""
            SELECT COUNT(*) FILTER (WHERE status = 'PENDING_REVIEW') AS pending_review,
                   COUNT(*) FILTER (WHERE status = 'RETURN_SHIPPED') AS return_shipped
            FROM trade_aftersale
            WHERE merchant_id = #{merchantId}
              AND status IN ('PENDING_REVIEW', 'RETURN_SHIPPED')
            """)
    AftersalePendingRow countPendingAftersales(@Param("merchantId") UUID merchantId);
}
