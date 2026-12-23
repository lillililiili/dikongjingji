package com.lowaltitude.inspection.demand.infrastructure.persistence;

import java.util.UUID;
import org.apache.ibatis.annotations.Update;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

public interface DemandBookingMapper {
    @Select("""
            SELECT b.quote_id, b.quote_version, b.provider_id, b.provider_name, b.amount_minor, b.service_method, b.summary,
                   q.schedule_text, q.duration_days, q.deliverables_text, q.first_visit_date, d.site_longitude AS longitude, d.site_latitude AS latitude
            FROM demand_inspection_booking b JOIN demand_quote q ON q.id = b.quote_id
              AND q.quote_version = b.quote_version AND b.demand_id = q.demand_id
            JOIN demand d ON d.id = b.demand_id
            WHERE q.id = #{quoteId} AND q.demand_id = #{demandId}
              AND q.quote_version = #{version} AND q.status = 'CHOSEN'
            """)
    Quote findChosen(@Param("demandId") UUID demandId, @Param("quoteId") UUID quoteId, @Param("version") int version);

    @Select("""
            SELECT EXISTS (SELECT 1 FROM identity_organization o
                WHERE o.id = #{providerId} AND o.organization_type = 'PROVIDER' AND o.status = 'ACTIVE'
                  AND EXISTS (SELECT 1 FROM identity_business_identity bi WHERE bi.organization_id = o.id
                              AND bi.kind = 'SERVICE_PROVIDER' AND bi.status = 'ACTIVE')
                  AND NOT o.listing_suspended AND o.qualification_reviewed_at IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM inspection_provider_profile p
                                  WHERE p.provider_id = o.id AND p.status = 'DISABLED')
                FOR SHARE OF o)
            """)
    boolean lockEligibleProvider(@Param("providerId") UUID providerId);

    @Select("SELECT reservation_id, request_hash FROM demand_inspection_booking WHERE demand_id = #{demandId} AND reservation_id IS NOT NULL")
    Link findLink(@Param("demandId") UUID demandId);

    @Select("""
            SELECT demand_id FROM demand_inspection_booking
            WHERE account_id = #{accountId} AND idempotency_key = #{key}
            """)
    UUID findDemandByKey(@Param("accountId") UUID accountId, @Param("key") UUID key);

    // 需求详情有新的预约入口，对应的 ETag 和更新时间也应随之变化。
    @Update("""
            WITH linked AS (
                UPDATE demand_inspection_booking SET reservation_id = #{reservationId},
                    idempotency_key = #{key}, request_hash = #{hash}
                WHERE demand_id = #{demandId} AND account_id = #{accountId} AND reservation_id IS NULL
                RETURNING demand_id
            )
            UPDATE demand SET version = version + 1, updated_at = CURRENT_TIMESTAMP
            WHERE id = (SELECT demand_id FROM linked)
            """)
    int attachSite(@Param("demandId") UUID demandId, @Param("reservationId") UUID reservationId,
                @Param("accountId") UUID accountId, @Param("key") UUID key, @Param("hash") String hash);

    record Quote(UUID quoteId, int quoteVersion, UUID providerId, String providerName, long amountMinor, String serviceMethod, String summary,
                 String scheduleText, int durationDays, String deliverablesText, java.time.LocalDate firstVisitDate,
                 Double longitude, Double latitude) { }
    record Link(UUID reservationId, String requestHash) { }
}
