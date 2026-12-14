package com.lowaltitude.inspection.serviceorder.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.UUID;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

public interface ServiceBookingMapper {

    @Select("""
            SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(
                concat(CAST(#{account} AS text), ':', CAST(#{key} AS text)), 71))
            """)
    int lockKey(@Param("account") UUID account, @Param("key") UUID key);

    @Select("""
            SELECT id, source_service_id AS service_id, city_code, address, scope_text AS scope, requested_visit_at,
                   customer_organization_id AS organization_id
            FROM service_order WHERE account_id = #{account} AND booking_key = #{key}
            """)
    Existing existing(@Param("account") UUID account, @Param("key") UUID key);

    record Existing(UUID id, UUID serviceId, String cityCode, String address, String scope,
                    OffsetDateTime requestedVisitAt, UUID organizationId) { }

    @Insert("""
            INSERT INTO service_order (id, order_no, booking_key, requested_visit_at, source_service_id,
                account_id, customer_kind, customer_organization_id, customer_organization_name, contact_name,
                provider_id, provider_name, type, title, city_code, city_name, address, scope_text, created_at, updated_at)
            VALUES (#{id}, #{orderNo}, #{key}, #{requestedVisitAt}, #{serviceId}, #{account}, #{customerKind},
                #{organizationId}, #{organizationName}, #{contact}, #{providerId}, #{providerName}, #{type},
                #{title}, #{cityCode}, #{cityName}, #{address}, #{scope}, #{at}, #{at})
            """)
    int insert(Booking booking);

    record Booking(UUID id, String orderNo, UUID key, OffsetDateTime requestedVisitAt, UUID serviceId,
                   UUID account, String customerKind, UUID organizationId, String organizationName, String contact,
                   UUID providerId, String providerName, String type, String title, String cityCode, String cityName,
                   String address, String scope, OffsetDateTime at) { }
}
