package com.lowaltitude.inspection.identity.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

public interface SupportAccountMapper {
    String MANAGED = """
            FROM identity_managed_support_account a JOIN identity_user u ON u.id = a.user_id
            WHERE a.organization_id = #{org} AND u.default_organization_id = a.organization_id
              AND EXISTS (SELECT 1 FROM identity_user_role ur JOIN identity_role r ON r.id = ur.role_id
                          WHERE ur.user_id = u.id AND r.role_code = 'PLATFORM_SUPPORT'
                            AND ur.organization_id IS NULL AND ur.valid_until IS NULL)
              AND NOT EXISTS (SELECT 1 FROM identity_user_role ur JOIN identity_role r ON r.id = ur.role_id
                              WHERE ur.user_id = u.id AND r.role_code <> 'PLATFORM_SUPPORT'
                                AND (ur.valid_until IS NULL OR ur.valid_until > now()))
            """;

    @Select("""
            SELECT o.id FROM identity_user u
            JOIN identity_organization o ON o.id = u.default_organization_id
            JOIN identity_organization_member m ON m.organization_id = o.id AND m.user_id = u.id
            JOIN identity_user_role ur ON ur.user_id = u.id AND ur.organization_id IS NULL
            JOIN identity_role r ON r.id = ur.role_id
            WHERE u.id = #{actor} AND u.status = 'ACTIVE' AND o.status = 'ACTIVE'
              AND o.organization_type = 'PLATFORM' AND m.member_status = 'ACTIVE'
              AND r.role_code = 'PLATFORM_OPERATOR' AND r.status = 'ACTIVE'
              AND ur.valid_from <= now() AND (ur.valid_until IS NULL OR ur.valid_until > now())
            """)
    UUID operatorOrganization(@Param("actor") UUID actor);

    @Select("SELECT count(*) " + MANAGED)
    long count(@Param("org") UUID org);

    @Select("SELECT u.id AS account_id, u.login_name, u.display_name, u.status, u.created_at " + MANAGED
            + " ORDER BY u.created_at DESC, u.id LIMIT #{limit} OFFSET #{offset}")
    List<Account> list(@Param("org") UUID org, @Param("offset") long offset, @Param("limit") int limit);

    @Select("SELECT user_id, request_signature FROM identity_managed_support_account "
            + "WHERE created_by = #{actor} AND create_key = #{key}")
    Receipt receipt(@Param("actor") UUID actor, @Param("key") UUID key);

    @Insert("""
            INSERT INTO identity_managed_support_account (user_id, organization_id, created_by, create_key, request_signature)
            VALUES (#{user}, #{org}, #{actor}, #{key}, #{signature})
            """)
    void register(@Param("user") UUID user, @Param("org") UUID org, @Param("actor") UUID actor,
                  @Param("key") UUID key, @Param("signature") String signature);

    @Select("SELECT u.status " + MANAGED + " AND u.id = #{user} FOR UPDATE OF u")
    String lockStatus(@Param("org") UUID org, @Param("user") UUID user);

    @Update("""
            UPDATE identity_user SET status = 'DISABLED', token_version = token_version + 1,
              version = version + 1, updated_at = now() WHERE id = #{user}
            """)
    void disable(@Param("user") UUID user);

    @Insert("""
            INSERT INTO identity_auth_audit
                (actor_user_id, action_code, target_type, target_id, organization_id, request_id, result_code)
            VALUES (#{actor}, #{action}, 'IDENTITY_USER', #{user}, #{org}, #{requestId}, 'SUCCESS')
            """)
    void audit(@Param("actor") UUID actor, @Param("action") String action, @Param("user") UUID user,
               @Param("org") UUID org, @Param("requestId") String requestId);

    record Account(UUID accountId, String loginName, String displayName, String status, OffsetDateTime createdAt) { }
    record Receipt(UUID userId, String requestSignature) { }
}
