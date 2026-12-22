package com.lowaltitude.inspection.rental.infrastructure.persistence;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 机构工作台的租赁待办。错过上门时间的预约只保留取回或到期任务，不再要求商家确认旧时间。
 */
public interface RentalProviderPendingMapper {

    record OrderPendingRow(long toHandover, long dueReturn, long requests, long upcoming,
                           long collectToday, long storeToday, long overdue) {
    }

    @Select("""
            SELECT (SELECT count(*) FROM rental_order
                      WHERE merchant_id = #{merchantId} AND status='AWAITING_HANDOVER') AS to_handover,
                   count(*) FILTER (WHERE end_date <= #{today}) AS due_return,
                   count(*) FILTER (WHERE requested) AS requests,
                   count(*) FILTER (WHERE task='UPCOMING') AS upcoming,
                   count(*) FILTER (WHERE task='COLLECT') AS collect_today,
                   count(*) FILTER (WHERE task='STORE') AS store_today,
                   count(*) FILTER (WHERE task='OVERDUE') AS overdue
              FROM (
            """ + RentalReturnMapper.TASKS + ") returns_due")
    OrderPendingRow countPendingOrders(@Param("merchantId") UUID merchantId, @Param("today") LocalDate today);

    @Select("""
            SELECT COUNT(*)
            FROM rental_inquiry i
            WHERE i.merchant_id = #{merchantId}
              AND NOT i.direct
              AND i.status = 'PENDING'
              AND i.quote_deadline > #{now}
            """)
    long countPendingInquiries(@Param("merchantId") UUID merchantId, @Param("now") OffsetDateTime now);
}
