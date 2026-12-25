package com.lowaltitude.inspection.identity.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 商家 / 服务商工作台「员工账号管理」（迁移 V023）数据库读写。
 */
public interface ProviderStaffMapper {

    @Select("""
            SELECT id
              FROM identity_organization
             WHERE id = #{organizationId}
               AND organization_type = 'PROVIDER'
               AND status = 'ACTIVE'
             FOR NO KEY UPDATE
            """)
    UUID lockActiveProviderOrganization(@Param("organizationId") UUID organizationId);

    @Select("""
            SELECT u.display_name
              FROM identity_user u
              JOIN identity_organization o ON o.id = #{organizationId}
                   AND o.organization_type = 'PROVIDER' AND o.status = 'ACTIVE'
              JOIN identity_organization_member m ON m.organization_id = o.id AND m.user_id = u.id
             WHERE u.id = #{actorId}
               AND u.default_organization_id = o.id
               AND u.status = 'ACTIVE'
               AND m.member_status = 'ACTIVE'
               AND m.removed_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM identity_provider_pilot p WHERE p.user_id = u.id)
               AND EXISTS (
                   SELECT 1 FROM identity_user_role ur
                   JOIN identity_role r ON r.id = ur.role_id
                   WHERE ur.user_id = u.id
                     AND ur.organization_id = o.id
                     AND r.role_code = 'PROVIDER_ADMIN'
                     AND r.status = 'ACTIVE'
                     AND ur.valid_from <= statement_timestamp()
                     AND (ur.valid_until IS NULL OR ur.valid_until > statement_timestamp())
               )
            """)
    String findActiveAdminDisplayName(@Param("organizationId") UUID organizationId,
                                      @Param("actorId") UUID actorId);

    @Select("""
            SELECT u.id AS user_id,
                   u.login_name,
                   u.display_name,
                   CASE WHEN EXISTS (
                       SELECT 1 FROM identity_user_role ur
                       JOIN identity_role r ON r.id = ur.role_id
                       WHERE ur.user_id = u.id
                         AND ur.organization_id = m.organization_id
                         AND r.role_code = 'PROVIDER_ADMIN'
                         AND r.status = 'ACTIVE'
                         AND ur.valid_from <= statement_timestamp()
                         AND (ur.valid_until IS NULL OR ur.valid_until > statement_timestamp())
                   ) THEN 'ADMIN' ELSE 'STAFF' END AS role,
                   CASE WHEN u.status = 'ACTIVE' AND m.member_status = 'ACTIVE'
                        THEN 'ACTIVE' ELSE 'DISABLED' END AS status,
                   m.version,
                   u.created_at
              FROM identity_organization_member m
              JOIN identity_user u ON u.id = m.user_id
             WHERE m.organization_id = #{organizationId}
               AND u.default_organization_id = #{organizationId}
               AND m.removed_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM identity_provider_pilot p WHERE p.user_id = u.id)
             ORDER BY CASE WHEN EXISTS (
                       SELECT 1 FROM identity_user_role ur
                       JOIN identity_role r ON r.id = ur.role_id
                       WHERE ur.user_id = u.id
                         AND ur.organization_id = m.organization_id
                         AND r.role_code = 'PROVIDER_ADMIN'
                         AND r.status = 'ACTIVE'
                         AND ur.valid_from <= statement_timestamp()
                         AND (ur.valid_until IS NULL OR ur.valid_until > statement_timestamp())
                   ) THEN 0 ELSE 1 END,
                   u.created_at ASC, u.id ASC
            """)
    List<StaffRow> listStaff(@Param("organizationId") UUID organizationId);

    @Select("""
            SELECT u.id AS user_id,
                   u.login_name,
                   u.display_name,
                   CASE WHEN EXISTS (
                       SELECT 1 FROM identity_user_role ur
                       JOIN identity_role r ON r.id = ur.role_id
                       WHERE ur.user_id = u.id
                         AND ur.organization_id = m.organization_id
                         AND r.role_code = 'PROVIDER_ADMIN'
                         AND r.status = 'ACTIVE'
                         AND ur.valid_from <= statement_timestamp()
                         AND (ur.valid_until IS NULL OR ur.valid_until > statement_timestamp())
                   ) THEN 'ADMIN' ELSE 'STAFF' END AS role,
                   CASE WHEN u.status = 'ACTIVE' AND m.member_status = 'ACTIVE'
                        THEN 'ACTIVE' ELSE 'DISABLED' END AS status,
                   m.version,
                   u.created_at
              FROM identity_organization_member m
              JOIN identity_user u ON u.id = m.user_id
             WHERE m.organization_id = #{organizationId}
               AND u.default_organization_id = #{organizationId}
               AND u.id = #{userId}
               AND m.removed_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM identity_provider_pilot p WHERE p.user_id = u.id)
             FOR UPDATE OF m, u
            """)
    StaffRow lockStaff(@Param("organizationId") UUID organizationId, @Param("userId") UUID userId);

    @Select("""
            SELECT count(*)
              FROM identity_organization_member m
              JOIN identity_user u ON u.id = m.user_id
             WHERE m.organization_id = #{organizationId}
               AND u.default_organization_id = #{organizationId}
               AND m.removed_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM identity_provider_pilot p WHERE p.user_id = u.id)
            """)
    long countActiveAndDisabledStaff(@Param("organizationId") UUID organizationId);

    @Select("""
            SELECT count(*)
              FROM identity_organization_member m
              JOIN identity_user u ON u.id = m.user_id
              JOIN identity_user_role ur ON ur.user_id = u.id AND ur.organization_id = m.organization_id
              JOIN identity_role r ON r.id = ur.role_id AND r.role_code = 'PROVIDER_ADMIN' AND r.status = 'ACTIVE'
             WHERE m.organization_id = #{organizationId}
               AND u.default_organization_id = #{organizationId}
               AND m.removed_at IS NULL
               AND m.member_status = 'ACTIVE'
               AND u.status = 'ACTIVE'
               AND NOT EXISTS (SELECT 1 FROM identity_provider_pilot p WHERE p.user_id = u.id)
               AND ur.valid_from <= statement_timestamp()
               AND (ur.valid_until IS NULL OR ur.valid_until > statement_timestamp())
               AND u.id <> #{excludedUserId}
            """)
    long countOtherActiveAdmins(@Param("organizationId") UUID organizationId,
                                @Param("excludedUserId") UUID excludedUserId);

    @Select("""
            SELECT command_hash, resource_id
              FROM identity_staff_command
             WHERE actor_id = #{actorId} AND command_key = #{commandKey}
            """)
    CommandRecord findCommand(@Param("actorId") UUID actorId, @Param("commandKey") UUID commandKey);

    @Insert("""
            INSERT INTO identity_staff_command (actor_id, command_key, command_hash, resource_id, created_at)
            VALUES (#{actorId}, #{commandKey}, #{commandHash}, #{resourceId}, #{at})
            """)
    int insertCommand(@Param("actorId") UUID actorId, @Param("commandKey") UUID commandKey,
                      @Param("commandHash") String commandHash, @Param("resourceId") UUID resourceId,
                      @Param("at") OffsetDateTime at);

    @Select("""
            INSERT INTO identity_user (login_name, display_name, password_hash, default_organization_id, created_at, updated_at)
            VALUES (#{loginName}, #{displayName}, #{passwordHash}, #{organizationId}, #{at}, #{at})
            ON CONFLICT (login_name) DO NOTHING
            RETURNING id
            """)
    @Options(flushCache = Options.FlushCachePolicy.TRUE)
    UUID insertStaffUser(@Param("loginName") String loginName, @Param("displayName") String displayName,
                         @Param("passwordHash") String passwordHash, @Param("organizationId") UUID organizationId,
                         @Param("at") OffsetDateTime at);

    @Insert("""
            INSERT INTO identity_organization_member (organization_id, user_id, member_status, version, created_at, updated_at)
            VALUES (#{organizationId}, #{userId}, 'ACTIVE', 0, #{at}, #{at})
            """)
    int insertStaffMember(@Param("organizationId") UUID organizationId, @Param("userId") UUID userId,
                          @Param("at") OffsetDateTime at);

    @Insert("""
            INSERT INTO identity_user_role (user_id, role_id, organization_id, valid_from)
            SELECT #{userId}, r.id, #{organizationId}, statement_timestamp()
              FROM identity_role r
             WHERE r.role_code = #{roleCode} AND r.status = 'ACTIVE'
            ON CONFLICT (user_id, role_id, COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid))
            DO UPDATE SET valid_from = EXCLUDED.valid_from, valid_until = NULL
            """)
    int grantOrganizationRole(@Param("userId") UUID userId, @Param("roleCode") String roleCode,
                              @Param("organizationId") UUID organizationId);

    @Update("""
            UPDATE identity_user_role ur
               SET valid_until = statement_timestamp()
              FROM identity_role r
             WHERE r.id = ur.role_id
               AND r.role_code = #{roleCode}
               AND ur.user_id = #{userId}
               AND ur.organization_id = #{organizationId}
               AND (ur.valid_until IS NULL OR ur.valid_until > statement_timestamp())
            """)
    int revokeOrganizationRole(@Param("userId") UUID userId, @Param("roleCode") String roleCode,
                               @Param("organizationId") UUID organizationId);

    @Update("""
            UPDATE identity_user
               SET display_name = #{displayName},
                   token_version = token_version + CASE WHEN #{bumpToken} THEN 1 ELSE 0 END,
                   version = version + 1,
                   updated_at = #{at}
             WHERE id = #{userId}
            """)
    int updateUserDisplayName(@Param("userId") UUID userId, @Param("displayName") String displayName,
                              @Param("bumpToken") boolean bumpToken, @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE identity_organization_member
               SET version = version + 1,
                   updated_at = #{at}
             WHERE organization_id = #{organizationId}
               AND user_id = #{userId}
               AND version = #{expectedVersion}
               AND removed_at IS NULL
            """)
    int bumpMemberVersion(@Param("organizationId") UUID organizationId, @Param("userId") UUID userId,
                          @Param("expectedVersion") int expectedVersion, @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE identity_user
               SET status = #{status},
                   token_version = token_version + 1,
                   version = version + 1,
                   updated_at = #{at}
             WHERE id = #{userId}
            """)
    int updateUserStatus(@Param("userId") UUID userId, @Param("status") String status,
                         @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE identity_organization_member
               SET member_status = #{status},
                   version = version + 1,
                   updated_at = #{at}
             WHERE organization_id = #{organizationId}
               AND user_id = #{userId}
               AND version = #{expectedVersion}
               AND removed_at IS NULL
            """)
    int updateMemberStatus(@Param("organizationId") UUID organizationId, @Param("userId") UUID userId,
                           @Param("status") String status, @Param("expectedVersion") int expectedVersion,
                           @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE identity_user
               SET password_hash = #{passwordHash},
                   token_version = token_version + 1,
                   version = version + 1,
                   updated_at = #{at}
             WHERE id = #{userId}
            """)
    int updateUserPassword(@Param("userId") UUID userId, @Param("passwordHash") String passwordHash,
                           @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE identity_organization_member
               SET member_status = 'DISABLED',
                   removed_at = #{at},
                   version = version + 1,
                   updated_at = #{at}
             WHERE organization_id = #{organizationId}
               AND user_id = #{userId}
               AND version = #{expectedVersion}
               AND removed_at IS NULL
            """)
    int softDeleteMember(@Param("organizationId") UUID organizationId, @Param("userId") UUID userId,
                         @Param("expectedVersion") int expectedVersion, @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE identity_user
               SET login_name = 'removed:' || id,
                   status = 'DISABLED',
                   token_version = token_version + 1,
                   version = version + 1,
                   updated_at = #{at}
             WHERE id = #{userId}
            """)
    int releaseDeletedUserLoginName(@Param("userId") UUID userId, @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE identity_refresh_token
               SET status = 'REVOKED',
                   revoked_at = #{at},
                   revoke_reason = 'ACCOUNT_CHANGED',
                   version = version + 1,
                   updated_at = #{at}
             WHERE user_id = #{userId} AND status = 'ACTIVE'
            """)
    int revokeRefreshTokens(@Param("userId") UUID userId, @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE identity_login_session
               SET revoked_at = #{at},
                   revoke_reason = 'SIGNED_OUT'
             WHERE user_id = #{userId} AND revoked_at IS NULL
            """)
    int revokeLoginSessions(@Param("userId") UUID userId, @Param("at") OffsetDateTime at);

    @Insert("""
            INSERT INTO identity_organization_operation (
                organization_id, action, detail, operator_id, operator_name, occurred_at
            )
            VALUES (#{organizationId}, #{action}, #{detail}, #{operatorId}, #{operatorName}, #{at})
            """)
    int insertOperation(@Param("organizationId") UUID organizationId, @Param("action") String action,
                        @Param("detail") String detail, @Param("operatorId") UUID operatorId,
                        @Param("operatorName") String operatorName, @Param("at") OffsetDateTime at);

    record StaffRow(UUID userId, String loginName, String displayName, String role, String status,
                    int version, OffsetDateTime createdAt) {
    }

    record CommandRecord(String commandHash, UUID resourceId) {
    }
}
