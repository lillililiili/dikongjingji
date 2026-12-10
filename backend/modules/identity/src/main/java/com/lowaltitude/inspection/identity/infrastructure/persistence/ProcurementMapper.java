package com.lowaltitude.inspection.identity.infrastructure.persistence;

import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

public interface ProcurementMapper extends OrganizationCreditMapper {
    record Subject(boolean operating, boolean active, String creditCode, String licenseNumber,
                   String enterpriseCode, String enterpriseStatus) {
        public boolean enabled() {
            return active && "ACTIVE".equals(enterpriseStatus);
        }

        public String displayCode() {
            return creditCode != null ? creditCode : enterpriseCode != null ? enterpriseCode : licenseNumber;
        }
    }

    @Select("""
            SELECT o.organization_type = 'PROVIDER' AS operating, o.status = 'ACTIVE' AS active, o.credit_code,
                   CASE WHEN q.license_number ~ '^[0-9A-HJ-NPQRTUWXY]{18}$' THEN q.license_number END AS license_number,
                   e.credit_code AS enterprise_code, e.status AS enterprise_status
            FROM identity_organization o
            LEFT JOIN identity_organization_qualification q ON q.organization_id=o.id
            LEFT JOIN identity_enterprise e ON e.organization_id=o.id
            WHERE o.id=#{id} AND o.organization_type IN ('PROVIDER','CUSTOMER')
              AND o.organization_code NOT LIKE 'PERSONAL-%'
            """)
    Subject subject(@Param("id") UUID id);

    record Member(UUID accountId, String loginName, String displayName, String role) {}

    @Select("""
            SELECT m.user_id AS account_id, u.login_name, u.display_name, m.member_role AS role
            FROM identity_enterprise_member m JOIN identity_user u ON u.id=m.user_id
            WHERE m.organization_id=#{id} AND m.status='ACTIVE'
            ORDER BY CASE m.member_role WHEN 'ADMIN' THEN 0 ELSE 1 END, m.joined_at, m.user_id
            """)
    List<Member> members(@Param("id") UUID id);

    @Select("SELECT id FROM identity_user WHERE login_name=#{login} AND status='ACTIVE' FOR NO KEY UPDATE")
    UUID lockAccountByLogin(@Param("login") String login);

    @Update("""
            UPDATE identity_enterprise SET status='ACTIVE', version=version+1, updated_at=statement_timestamp()
            WHERE organization_id=#{id} AND credit_code=#{creditCode} AND status='DISSOLVED'
            """)
    int reactivate(@Param("id") UUID id, @Param("creditCode") String creditCode);

    @Update("""
            UPDATE identity_organization SET organization_type='PROVIDER', listing_suspended=true,
                   qualification_reviewed_at=NULL, version=version+1, updated_at=statement_timestamp()
            WHERE id=#{id} AND organization_type='CUSTOMER' AND status='ACTIVE'
            """)
    int startOperating(@Param("id") UUID id);
}
