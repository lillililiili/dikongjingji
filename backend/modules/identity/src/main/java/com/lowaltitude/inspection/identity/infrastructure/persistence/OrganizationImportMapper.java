package com.lowaltitude.inspection.identity.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.identity.application.OrganizationImportService.SubjectKey;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 批量导入经营主体和操作员账号（S2-3，contracts/openapi-ops-import.yaml 的 ORGANIZATIONS 类）。按 organization_code
 * 找机构、按登录名找账号；账号、成员、角色、操作记录的写法沿用 {@link OrganizationOnboardingMapper}。全部绑定参数。
 */
public interface OrganizationImportMapper {

    @Select("""
            SELECT id, organization_type, status
            FROM identity_organization
            WHERE organization_code = #{code}
            """)
    OrganizationRef findByCode(@Param("code") String code);

    @Select("""
            <script>
            SELECT id, organization_code, organization_type, status
            FROM identity_organization
            WHERE organization_code IN
            <foreach collection="codes" item="code" open="(" separator="," close=")">#{code}</foreach>
            </script>
            """)
    List<OrganizationCodeRef> findByCodes(@Param("codes") List<String> codes);

    @Select("""
            <script>
            SELECT id FROM identity_organization WHERE organization_code IN
            <foreach collection="codes" item="code" open="(" separator="," close=")">#{code}</foreach>
            ORDER BY organization_code COLLATE "C" FOR NO KEY UPDATE
            </script>
            """)
    List<UUID> lockByCodes(@Param("codes") List<String> codes);

    record IdentityIssue(String code, String message) {}

    /** 批量匹配现有主体和历史候选；预检只报问题，不按名称绑定或授予权限。 */
    @Select("""
            <script>
            WITH incoming(code, name, credit) AS (VALUES
              <foreach collection="subjects" item="s" separator=",">
                (CAST(#{s.code} AS text), CAST(#{s.name} AS text), CAST(#{s.creditCode} AS text))
              </foreach>
            ), checked AS (
              SELECT r.code, CASE
                WHEN EXISTS (SELECT 1 FROM identity_organization_credit_candidate c WHERE c.credit_code=r.credit
                             AND c.organization_id IS DISTINCT FROM o.id)
                  THEN '该信用代码已有其他机构档案，请核对并使用原机构编号'
                WHEN EXISTS (SELECT 1 FROM identity_organization_credit_candidate c WHERE c.organization_id=o.id
                             AND c.credit_code != r.credit)
                  THEN '信用代码与此编号的原机构不一致，请核对原主体'
                WHEN o.id IS NULL AND EXISTS (SELECT 1 FROM identity_organization n
                      LEFT JOIN identity_organization_qualification q ON q.organization_id=n.id
                      WHERE n.organization_type IN ('CUSTOMER','PROVIDER') AND n.organization_code NOT LIKE 'PERSONAL-%'
                        AND (lower(btrim(n.organization_name))=lower(r.name) OR lower(btrim(q.subject_name))=lower(r.name))
                        AND NOT EXISTS (SELECT 1 FROM identity_organization_credit_candidate c WHERE c.organization_id=n.id))
                  THEN '有同名旧档缺少信用代码，请核对并使用原机构编号'
              END AS message
              FROM incoming r LEFT JOIN identity_organization o ON o.organization_code=r.code
            )
            SELECT code, message FROM checked WHERE message IS NOT NULL
            </script>
            """)
    @Options(flushCache = Options.FlushCachePolicy.TRUE, useCache = false)
    List<IdentityIssue> identityIssues(@Param("subjects") List<SubjectKey> subjects);

    @Select("""
            INSERT INTO identity_organization (organization_code, organization_name, organization_type, status,
                                               qualification_reviewed_at, listing_suspended, created_at, updated_at)
            VALUES (#{code}, #{name}, #{type}, #{status}, CAST(#{reviewedAt} AS timestamptz),
                    #{type} = 'PROVIDER' AND CAST(#{reviewedAt} AS timestamptz) IS NULL, #{at}, #{at})
            ON CONFLICT (organization_code) DO NOTHING
            RETURNING id
            """)
    @Options(flushCache = Options.FlushCachePolicy.TRUE)
    UUID insertOrganization(@Param("code") String code, @Param("name") String name, @Param("type") String type,
                            @Param("status") String status, @Param("reviewedAt") OffsetDateTime reviewedAt,
                            @Param("at") OffsetDateTime at);

    /** 第二次导入同一个编码：改名称、状态和审核时间（类型不改）；经营机构能不能上架按有没有审核时间（V013）。 */
    @Update("""
            UPDATE identity_organization
            SET organization_name = #{name},
                status = #{status},
                qualification_reviewed_at = CAST(#{reviewedAt} AS timestamptz),
                listing_suspended = organization_type = 'PROVIDER' AND CAST(#{reviewedAt} AS timestamptz) IS NULL,
                version = version + 1,
                updated_at = #{at}
            WHERE id = #{organizationId}
            """)
    int updateOrganization(@Param("organizationId") UUID organizationId, @Param("name") String name,
                           @Param("status") String status, @Param("reviewedAt") OffsetDateTime reviewedAt,
                           @Param("at") OffsetDateTime at);

    /** 专职飞手保留此登录名，普通工作台账号导入不能修改其资料或角色。 */
    @Select("""
            SELECT u.id account_id, CASE WHEN p.user_id IS NULL THEN u.default_organization_id END default_organization_id
            FROM identity_user u LEFT JOIN identity_provider_pilot p ON p.user_id=u.id
            WHERE login_name = #{loginName}
            """)
    LoginRef findLogin(@Param("loginName") String loginName);

    @Select("""
            <script>
            SELECT u.login_name, CASE WHEN p.user_id IS NULL THEN u.default_organization_id END default_organization_id
            FROM identity_user u LEFT JOIN identity_provider_pilot p ON p.user_id=u.id
            WHERE login_name IN
            <foreach collection="logins" item="login" open="(" separator="," close=")">#{login}</foreach>
            </script>
            """)
    List<LoginOwner> findLogins(@Param("logins") List<String> logins);

    @Update("""
            UPDATE identity_user
            SET display_name = #{displayName},
                version = version + 1,
                updated_at = #{at}
            WHERE id = #{accountId}
              AND display_name <> #{displayName}
            """)
    int updateDisplayName(@Param("accountId") UUID accountId, @Param("displayName") String displayName,
                          @Param("at") OffsetDateTime at);

    /** 这个账号在这家机构现在有效的角色编码。 */
    @Select("""
            SELECT r.role_code
            FROM identity_user_role ur
            JOIN identity_role r ON r.id = ur.role_id
            WHERE ur.user_id = #{accountId}
              AND ur.organization_id = #{organizationId}
              AND r.status = 'ACTIVE' AND r.scope_type = 'ORGANIZATION'
              AND ur.valid_from <= statement_timestamp()
              AND (ur.valid_until IS NULL OR ur.valid_until > statement_timestamp())
            """)
    List<String> findRoles(@Param("accountId") UUID accountId, @Param("organizationId") UUID organizationId);

    record OrganizationRef(UUID id, String organizationType, String status) {
    }

    record OrganizationCodeRef(UUID id, String organizationCode, String organizationType, String status) {
    }

    record LoginRef(UUID accountId, UUID defaultOrganizationId) {
    }

    record LoginOwner(String loginName, UUID defaultOrganizationId) {
    }
}
