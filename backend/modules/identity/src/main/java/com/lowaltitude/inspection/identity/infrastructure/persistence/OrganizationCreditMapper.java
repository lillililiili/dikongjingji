package com.lowaltitude.inspection.identity.infrastructure.persistence;

import java.util.UUID;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** Shared by operator, merchant and buyer registration. Hold the same lock until the transaction commits. */
public interface OrganizationCreditMapper {
    @Select("""
            SELECT 1 FROM (SELECT pg_advisory_xact_lock(
                hashtextextended('organization-credit:' || #{creditCode}, 0))) locked
            """)
    int lockCreditCode(@Param("creditCode") String creditCode);

    @Select("""
            SELECT EXISTS (SELECT 1 FROM identity_organization_credit_candidate
               WHERE credit_code = #{creditCode} AND organization_id IS DISTINCT FROM CAST(#{organizationId} AS uuid))
            """)
    boolean hasOtherSubject(@Param("creditCode") String creditCode, @Param("organizationId") UUID organizationId);

    /** A code-less legacy record with exactly this legal name needs operator identification first. */
    @Select("""
            SELECT EXISTS (SELECT 1 FROM identity_organization o
                LEFT JOIN identity_organization_qualification q ON q.organization_id=o.id
                WHERE o.organization_type IN ('PROVIDER', 'CUSTOMER') AND o.organization_code NOT LIKE 'PERSONAL-%'
                  AND (lower(btrim(o.organization_name))=lower(#{name}) OR lower(btrim(q.subject_name))=lower(#{name}))
                  AND NOT EXISTS (SELECT 1 FROM identity_organization_credit_candidate c WHERE c.organization_id=o.id))
            """)
    boolean hasUnidentifiedName(@Param("name") String name);

    @Update("""
            UPDATE identity_organization SET credit_code = #{creditCode}
             WHERE id = #{organizationId} AND (credit_code IS NULL OR credit_code = #{creditCode})
            """)
    int bindCreditCode(@Param("organizationId") UUID organizationId, @Param("creditCode") String creditCode);
}
