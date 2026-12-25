package com.lowaltitude.inspection.identity.infrastructure.persistence;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 在线活跃时长采集与独立看板数据库访问（迁移 V024）。
 */
public interface PresenceMapper {

    // ---- 并发锁与身份归属解析 ----

    @Select("""
            SELECT 1 FROM (
                SELECT pg_advisory_xact_lock(hashtextextended('identity-presence:' || CAST(#{userId} AS text), 0))
            ) locked
            """)
    Integer lockUserPresence(@Param("userId") UUID userId);

    @Select("""
            SELECT u.id AS user_id,
                   u.display_name,
                   u.status,
                   u.default_organization_id,
                   o.organization_type AS default_organization_type,
                   o.status AS default_organization_status,
                   EXISTS (
                       SELECT 1 FROM identity_organization_member m
                        WHERE m.organization_id = u.default_organization_id
                          AND m.user_id = u.id
                          AND m.member_status = 'ACTIVE'
                          AND m.removed_at IS NULL
                   ) AS active_default_member,
                   EXISTS (
                       SELECT 1 FROM identity_provider_pilot p
                        WHERE p.user_id = u.id
                          AND p.organization_id = u.default_organization_id
                          AND p.removed_at IS NULL
                   ) AS active_pilot,
                   EXISTS (
                       SELECT 1 FROM identity_user_role ur
                        JOIN identity_role r ON r.id = ur.role_id
                       WHERE ur.user_id = u.id
                         AND ur.organization_id = u.default_organization_id
                         AND r.role_code = 'PROVIDER_OPERATOR'
                         AND r.status = 'ACTIVE'
                         AND ur.valid_from <= statement_timestamp()
                         AND (ur.valid_until IS NULL OR ur.valid_until > statement_timestamp())
                   ) AS has_provider_operator,
                   EXISTS (
                       SELECT 1 FROM identity_user_role ur
                        JOIN identity_role r ON r.id = ur.role_id
                       WHERE ur.user_id = u.id
                         AND r.role_code = 'CUSTOMER'
                         AND r.status = 'ACTIVE'
                         AND ur.valid_from <= statement_timestamp()
                         AND (ur.valid_until IS NULL OR ur.valid_until > statement_timestamp())
                   ) AS has_customer,
                   EXISTS (
                       SELECT 1 FROM identity_user_role ur
                        JOIN identity_role r ON r.id = ur.role_id
                       WHERE ur.user_id = u.id
                         AND r.role_code IN ('PLATFORM_OPERATOR', 'PLATFORM_SUPPORT')
                         AND r.status = 'ACTIVE'
                         AND ur.valid_from <= statement_timestamp()
                         AND (ur.valid_until IS NULL OR ur.valid_until > statement_timestamp())
                   ) AS has_platform_role
              FROM identity_user u
              LEFT JOIN identity_organization o ON o.id = u.default_organization_id
             WHERE u.id = #{userId}
            """)
    SubjectContextRow findSubjectContext(@Param("userId") UUID userId);

    @Select("""
            SELECT EXISTS (
                SELECT 1 FROM identity_enterprise_member m
                JOIN identity_enterprise e ON e.organization_id = m.organization_id AND e.status = 'ACTIVE'
                JOIN identity_organization o ON o.id = e.organization_id AND o.status = 'ACTIVE'
                WHERE m.user_id = #{userId}
                  AND m.organization_id = #{enterpriseId}
                  AND m.status = 'ACTIVE'
            )
            """)
    boolean isActiveEnterpriseMember(@Param("userId") UUID userId, @Param("enterpriseId") UUID enterpriseId);

    // ---- 活跃流水读写 ----

    @Select("""
            SELECT id, user_id, identity_kind, scope_organization_id, scope_key, terminal,
                   client_instance_id, login_session_id, status, started_at, last_signal_at, ended_at, duration_seconds
              FROM identity_presence_session
             WHERE user_id = #{userId}
               AND client_instance_id = #{clientInstanceId}
               AND status = 'OPEN'
             ORDER BY started_at ASC
            """)
    List<OpenSessionRow> findOpenSessionsByInstance(@Param("userId") UUID userId,
                                                    @Param("clientInstanceId") String clientInstanceId);

    @Select("""
            SELECT id, user_id, identity_kind, scope_organization_id, scope_key, terminal,
                   client_instance_id, login_session_id, status, started_at, last_signal_at, ended_at, duration_seconds
              FROM identity_presence_session
             WHERE user_id = #{userId}
               AND status = 'OPEN'
               AND (CAST(#{loginSessionId} AS uuid) IS NULL OR login_session_id = CAST(#{loginSessionId} AS uuid))
            """)
    List<OpenSessionRow> findOpenSessionsByLogin(@Param("userId") UUID userId,
                                                 @Param("loginSessionId") UUID loginSessionId);

    @Select("""
            INSERT INTO identity_presence_session (
                user_id, identity_kind, scope_organization_id, terminal, client_instance_id, login_session_id,
                status, started_at, last_signal_at, ended_at, duration_seconds, created_at, updated_at
            )
            VALUES (
                #{userId}, #{identityKind}, CAST(#{scopeOrganizationId} AS uuid), #{terminal}, #{clientInstanceId},
                CAST(#{loginSessionId} AS uuid), 'OPEN', #{at}, #{at}, #{at}, 0, #{at}, #{at}
            )
            RETURNING id
            """)
    @Options(flushCache = Options.FlushCachePolicy.TRUE)
    UUID insertOpenSession(@Param("userId") UUID userId,
                           @Param("identityKind") String identityKind,
                           @Param("scopeOrganizationId") UUID scopeOrganizationId,
                           @Param("terminal") String terminal,
                           @Param("clientInstanceId") String clientInstanceId,
                           @Param("loginSessionId") UUID loginSessionId,
                           @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE identity_presence_session
               SET last_signal_at = #{at},
                   ended_at = #{at},
                   duration_seconds = GREATEST(0, EXTRACT(EPOCH FROM (#{at} - started_at))::integer),
                   updated_at = #{at}
             WHERE id = #{sessionId} AND status = 'OPEN'
            """)
    int extendOpenSession(@Param("sessionId") UUID sessionId, @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE identity_presence_session
               SET status = 'CLOSED',
                   ended_at = #{endedAt},
                   last_signal_at = GREATEST(last_signal_at, #{endedAt}),
                   duration_seconds = GREATEST(0, EXTRACT(EPOCH FROM (#{endedAt} - started_at))::integer),
                   end_reason = #{endReason},
                   updated_at = #{updatedAt}
             WHERE id = #{sessionId} AND status = 'OPEN'
            """)
    int closeSession(@Param("sessionId") UUID sessionId,
                     @Param("endedAt") OffsetDateTime endedAt,
                     @Param("endReason") String endReason,
                     @Param("updatedAt") OffsetDateTime updatedAt);

    @Update("""
            UPDATE identity_presence_session
               SET status = 'CLOSED',
                   end_reason = 'HEARTBEAT_EXPIRED',
                   updated_at = #{now}
             WHERE status = 'OPEN'
               AND last_signal_at < #{expiredBefore}
            """)
    int closeExpiredOpenSessions(@Param("expiredBefore") OffsetDateTime expiredBefore,
                                 @Param("now") OffsetDateTime now);

    // ---- 按日去重重算与累计同步 ----

    @Select("""
            SELECT started_at, ended_at
              FROM identity_presence_session
             WHERE user_id = #{userId}
               AND identity_kind = #{identityKind}
               AND scope_key = #{scopeKey}
               AND started_at < #{dayEnd}
               AND (ended_at > #{dayStart} OR started_at >= #{dayStart})
            """)
    List<IntervalRow> findIntervalsOverlappingDay(@Param("userId") UUID userId,
                                                  @Param("identityKind") String identityKind,
                                                  @Param("scopeKey") UUID scopeKey,
                                                  @Param("dayStart") OffsetDateTime dayStart,
                                                  @Param("dayEnd") OffsetDateTime dayEnd);

    @Select("""
            SELECT active_seconds
              FROM identity_presence_daily
             WHERE user_id = #{userId}
               AND identity_kind = #{identityKind}
               AND scope_key = #{scopeKey}
               AND stat_date = #{statDate}
            """)
    Integer findDailyActiveSeconds(@Param("userId") UUID userId,
                                   @Param("identityKind") String identityKind,
                                   @Param("scopeKey") UUID scopeKey,
                                   @Param("statDate") LocalDate statDate);

    @Insert("""
            INSERT INTO identity_presence_daily (
                user_id, identity_kind, scope_organization_id, scope_key, stat_date,
                active_seconds, session_count, last_active_at, updated_at
            )
            VALUES (
                #{userId}, #{identityKind}, CAST(#{scopeOrganizationId} AS uuid), #{scopeKey}, #{statDate},
                #{activeSeconds}, #{sessionCount}, #{lastActiveAt}, #{updatedAt}
            )
            ON CONFLICT (user_id, identity_kind, scope_key, stat_date)
            DO UPDATE SET active_seconds = EXCLUDED.active_seconds,
                          session_count = EXCLUDED.session_count,
                          last_active_at = GREATEST(identity_presence_daily.last_active_at, EXCLUDED.last_active_at),
                          updated_at = EXCLUDED.updated_at
            """)
    int upsertDaily(@Param("userId") UUID userId,
                    @Param("identityKind") String identityKind,
                    @Param("scopeOrganizationId") UUID scopeOrganizationId,
                    @Param("scopeKey") UUID scopeKey,
                    @Param("statDate") LocalDate statDate,
                    @Param("activeSeconds") int activeSeconds,
                    @Param("sessionCount") int sessionCount,
                    @Param("lastActiveAt") OffsetDateTime lastActiveAt,
                    @Param("updatedAt") OffsetDateTime updatedAt);

    @Insert("""
            INSERT INTO identity_presence_total (
                user_id, identity_kind, scope_organization_id, scope_key, total_seconds, last_active_at, updated_at
            )
            VALUES (
                #{userId}, #{identityKind}, CAST(#{scopeOrganizationId} AS uuid), #{scopeKey},
                GREATEST(0, #{deltaSeconds}), #{lastActiveAt}, #{updatedAt}
            )
            ON CONFLICT (user_id, identity_kind, scope_key)
            DO UPDATE SET total_seconds = GREATEST(0, identity_presence_total.total_seconds + #{deltaSeconds}),
                          last_active_at = GREATEST(identity_presence_total.last_active_at, EXCLUDED.last_active_at),
                          updated_at = EXCLUDED.updated_at
            """)
    int upsertTotalDelta(@Param("userId") UUID userId,
                         @Param("identityKind") String identityKind,
                         @Param("scopeOrganizationId") UUID scopeOrganizationId,
                         @Param("scopeKey") UUID scopeKey,
                         @Param("deltaSeconds") long deltaSeconds,
                         @Param("lastActiveAt") OffsetDateTime lastActiveAt,
                         @Param("updatedAt") OffsetDateTime updatedAt);

    // ---- 运营端看板视角 1：个人客户在线时长 ----

    String PERSONAL_CUSTOMER_WHERE = """
            WHERE (
                u.status = 'CLOSED'
                OR EXISTS (
                    SELECT 1 FROM identity_user_role ur
                    JOIN identity_role r ON r.id = ur.role_id
                    WHERE ur.user_id = u.id
                      AND r.role_code = 'CUSTOMER'
                      AND r.status = 'ACTIVE'
                      AND ur.valid_from &lt;= statement_timestamp()
                      AND (ur.valid_until IS NULL OR ur.valid_until &gt; statement_timestamp())
                )
                OR EXISTS (
                    SELECT 1 FROM identity_presence_total pt_any
                    WHERE pt_any.user_id = u.id AND pt_any.identity_kind = 'CUSTOMER_PERSONAL'
                )
            )
            AND NOT EXISTS (SELECT 1 FROM identity_provider_pilot pp WHERE pp.user_id = u.id)
            <if test="filterStatus == 'ACTIVE'">
              AND u.status = 'ACTIVE'
              AND NOT EXISTS (SELECT 1 FROM identity_closure_request cr WHERE cr.user_id = u.id AND cr.status = 'PENDING')
            </if>
            <if test="filterStatus == 'CLOSING'">
              AND u.status = 'ACTIVE'
              AND EXISTS (SELECT 1 FROM identity_closure_request cr WHERE cr.user_id = u.id AND cr.status = 'PENDING')
            </if>
            <if test="filterStatus == 'CLOSED'">
              AND u.status = 'CLOSED'
            </if>
            <if test="filterStatus == 'ABNORMAL'">
              AND u.status IN ('LOCKED', 'DISABLED')
            </if>
            <if test="phone != null">
              AND (u.mobile = #{phone} OR u.login_name = #{phone})
            </if>
            <if test="exactUserId != null">
              AND u.id = #{exactUserId}
            </if>
            <if test="keywordLike != null">
              AND (u.display_name ILIKE #{keywordLike} ESCAPE '\\'
                   OR (u.status &lt;&gt; 'CLOSED'
                       AND NOT (u.login_name ~ '^1[3-9][0-9]{9}$')
                       AND u.login_name ILIKE #{keywordLike} ESCAPE '\\')
                   OR right(CAST(u.id AS text), 4) = lower(#{rawKeyword}))
            </if>
            """;

    @Select("<script>SELECT count(*) FROM identity_user u " + PERSONAL_CUSTOMER_WHERE + "</script>")
    long countPersonalCustomers(@Param("filterStatus") String filterStatus,
                                @Param("phone") String phone,
                                @Param("exactUserId") UUID exactUserId,
                                @Param("rawKeyword") String rawKeyword,
                                @Param("keywordLike") String keywordLike);

    @Select("""
            <script>
            WITH period_agg AS (
                SELECT d.user_id, SUM(d.active_seconds)::bigint AS period_seconds
                  FROM identity_presence_daily d
                 WHERE d.identity_kind = 'CUSTOMER_PERSONAL'
                   AND d.stat_date BETWEEN #{fromDate} AND #{toDate}
                 GROUP BY d.user_id
            )
            SELECT u.id AS user_id,
                   u.display_name,
                   u.login_name,
                   u.mobile,
                   u.status,
                   EXISTS (SELECT 1 FROM identity_closure_request cr
                            WHERE cr.user_id = u.id AND cr.status = 'PENDING') AS closing,
                   EXISTS (SELECT 1 FROM identity_presence_session ps
                            WHERE ps.user_id = u.id
                              AND ps.identity_kind = 'CUSTOMER_PERSONAL'
                              AND ps.status = 'OPEN'
                              AND ps.last_signal_at &gt;= #{activeCutoff}) AS online,
                   COALESCE(p.period_seconds, 0) AS period_seconds,
                   COALESCE(t.total_seconds, 0) AS total_seconds,
                   t.last_active_at
              FROM identity_user u
              LEFT JOIN period_agg p ON p.user_id = u.id
              LEFT JOIN identity_presence_total t
                     ON t.user_id = u.id
                    AND t.identity_kind = 'CUSTOMER_PERSONAL'
                    AND t.scope_key = '00000000-0000-0000-0000-000000000000'::uuid
            """ + PERSONAL_CUSTOMER_WHERE + """
            <choose>
              <when test="sort == 'PERIOD_ASC'">ORDER BY period_seconds ASC, total_seconds ASC, u.created_at DESC, u.id ASC</when>
              <when test="sort == 'TOTAL_DESC'">ORDER BY total_seconds DESC, period_seconds DESC, u.created_at DESC, u.id ASC</when>
              <when test="sort == 'TOTAL_ASC'">ORDER BY total_seconds ASC, period_seconds ASC, u.created_at DESC, u.id ASC</when>
              <when test="sort == 'LAST_ACTIVE_DESC'">ORDER BY t.last_active_at DESC NULLS LAST, period_seconds DESC, u.id ASC</when>
              <otherwise>ORDER BY period_seconds DESC, total_seconds DESC, u.created_at DESC, u.id ASC</otherwise>
            </choose>
             LIMIT #{limit} OFFSET #{offset}
            </script>
            """)
    List<PersonalCustomerRow> findPersonalCustomers(@Param("fromDate") LocalDate fromDate,
                                                    @Param("toDate") LocalDate toDate,
                                                    @Param("activeCutoff") OffsetDateTime activeCutoff,
                                                    @Param("filterStatus") String filterStatus,
                                                    @Param("phone") String phone,
                                                    @Param("exactUserId") UUID exactUserId,
                                                    @Param("rawKeyword") String rawKeyword,
                                                    @Param("keywordLike") String keywordLike,
                                                    @Param("sort") String sort,
                                                    @Param("limit") int limit,
                                                    @Param("offset") int offset);

    // ---- 运营端看板视角 2：企业采购客户汇总及成员下钻 ----

    String ENTERPRISE_WHERE = """
            WHERE (e.organization_id IS NOT NULL
                   OR EXISTS (SELECT 1 FROM identity_presence_total pt_e
                               WHERE pt_e.scope_organization_id = o.id
                                 AND pt_e.identity_kind = 'CUSTOMER_ENTERPRISE'))
              AND o.organization_code NOT LIKE 'PERSONAL-%'
            <if test="filterStatus == 'ACTIVE'">
              AND o.status = 'ACTIVE' AND (e.status IS NULL OR e.status = 'ACTIVE')
            </if>
            <if test="filterStatus == 'DISABLED'">
              AND (o.status &lt;&gt; 'ACTIVE' OR (e.status IS NOT NULL AND e.status &lt;&gt; 'ACTIVE'))
            </if>
            <if test="exactOrgId != null">
              AND o.id = #{exactOrgId}
            </if>
            <if test="keywordLike != null">
              AND (o.organization_name ILIKE #{keywordLike} ESCAPE '\\'
                   OR o.organization_code ILIKE #{keywordLike} ESCAPE '\\'
                   OR COALESCE(e.credit_code, o.credit_code) = upper(#{rawKeyword}))
            </if>
            """;

    @Select("""
            <script>
            SELECT count(*)
              FROM identity_organization o
              LEFT JOIN identity_enterprise e ON e.organization_id = o.id
            """ + ENTERPRISE_WHERE + "</script>")
    long countEnterprises(@Param("filterStatus") String filterStatus,
                          @Param("exactOrgId") UUID exactOrgId,
                          @Param("rawKeyword") String rawKeyword,
                          @Param("keywordLike") String keywordLike);

    @Select("""
            <script>
            WITH period_agg AS (
                SELECT d.scope_organization_id AS org_id,
                       SUM(d.active_seconds)::bigint AS period_seconds
                  FROM identity_presence_daily d
                 WHERE d.identity_kind = 'CUSTOMER_ENTERPRISE'
                   AND d.stat_date BETWEEN #{fromDate} AND #{toDate}
                 GROUP BY d.scope_organization_id
            ),
            total_agg AS (
                SELECT t.scope_organization_id AS org_id,
                       SUM(t.total_seconds)::bigint AS total_seconds,
                       MAX(t.last_active_at) AS last_active_at
                  FROM identity_presence_total t
                 WHERE t.identity_kind = 'CUSTOMER_ENTERPRISE'
                 GROUP BY t.scope_organization_id
            )
            SELECT o.id AS enterprise_id,
                   o.organization_name AS enterprise_name,
                   COALESCE(e.credit_code, o.credit_code) AS credit_code,
                   o.city_code,
                   CASE WHEN o.status = 'ACTIVE' AND (e.status IS NULL OR e.status = 'ACTIVE')
                        THEN 'ACTIVE' ELSE 'DISABLED' END AS status,
                   (SELECT count(*)::integer FROM identity_enterprise_member em
                     WHERE em.organization_id = o.id AND em.status = 'ACTIVE') AS active_member_count,
                   COALESCE(p.period_seconds, 0) AS period_seconds,
                   COALESCE(t.total_seconds, 0) AS total_seconds,
                   t.last_active_at
              FROM identity_organization o
              LEFT JOIN identity_enterprise e ON e.organization_id = o.id
              LEFT JOIN period_agg p ON p.org_id = o.id
              LEFT JOIN total_agg t ON t.org_id = o.id
            """ + ENTERPRISE_WHERE + """
            <choose>
              <when test="sort == 'PERIOD_ASC'">ORDER BY period_seconds ASC, total_seconds ASC, o.created_at DESC, o.id ASC</when>
              <when test="sort == 'TOTAL_DESC'">ORDER BY total_seconds DESC, period_seconds DESC, o.created_at DESC, o.id ASC</when>
              <when test="sort == 'TOTAL_ASC'">ORDER BY total_seconds ASC, period_seconds ASC, o.created_at DESC, o.id ASC</when>
              <when test="sort == 'LAST_ACTIVE_DESC'">ORDER BY t.last_active_at DESC NULLS LAST, period_seconds DESC, o.id ASC</when>
              <otherwise>ORDER BY period_seconds DESC, total_seconds DESC, o.created_at DESC, o.id ASC</otherwise>
            </choose>
             LIMIT #{limit} OFFSET #{offset}
            </script>
            """)
    List<EnterpriseDurationRow> findEnterprises(@Param("fromDate") LocalDate fromDate,
                                                @Param("toDate") LocalDate toDate,
                                                @Param("filterStatus") String filterStatus,
                                                @Param("exactOrgId") UUID exactOrgId,
                                                @Param("rawKeyword") String rawKeyword,
                                                @Param("keywordLike") String keywordLike,
                                                @Param("sort") String sort,
                                                @Param("limit") int limit,
                                                @Param("offset") int offset);

    @Select("""
            SELECT o.id, o.organization_name
              FROM identity_organization o
              LEFT JOIN identity_enterprise e ON e.organization_id = o.id
             WHERE o.id = #{enterpriseId}
               AND (e.organization_id IS NOT NULL
                    OR EXISTS (SELECT 1 FROM identity_presence_total pt
                                WHERE pt.scope_organization_id = o.id AND pt.identity_kind = 'CUSTOMER_ENTERPRISE'))
            """)
    OrgNameRow findEnterpriseHeader(@Param("enterpriseId") UUID enterpriseId);

    String ENTERPRISE_MEMBER_CTE = """
            WITH latest_membership AS (
                SELECT DISTINCT ON (em.user_id)
                       em.user_id,
                       em.member_role,
                       em.status AS member_status,
                       em.joined_at
                  FROM identity_enterprise_member em
                 WHERE em.organization_id = #{enterpriseId}
                 ORDER BY em.user_id,
                          CASE WHEN em.status = 'ACTIVE' THEN 0 ELSE 1 END,
                          em.joined_at DESC,
                          em.id DESC
            ),
            candidate_users AS (
                SELECT user_id FROM latest_membership
                UNION
                SELECT pt.user_id FROM identity_presence_total pt
                 WHERE pt.identity_kind = 'CUSTOMER_ENTERPRISE'
                   AND pt.scope_organization_id = #{enterpriseId}
            ),
            period_agg AS (
                SELECT d.user_id, SUM(d.active_seconds)::bigint AS period_seconds
                  FROM identity_presence_daily d
                 WHERE d.identity_kind = 'CUSTOMER_ENTERPRISE'
                   AND d.scope_organization_id = #{enterpriseId}
                   AND d.stat_date BETWEEN #{fromDate} AND #{toDate}
                 GROUP BY d.user_id
            ),
            enriched AS (
                SELECT u.id AS user_id,
                       u.display_name,
                       u.login_name,
                       u.mobile,
                       u.status AS raw_account_status,
                       EXISTS (SELECT 1 FROM identity_closure_request cr
                                WHERE cr.user_id = u.id AND cr.status = 'PENDING') AS closing,
                       COALESCE(lm.member_role, 'MEMBER') AS member_role,
                       COALESCE(lm.member_status, 'LEFT') AS member_status,
                       EXISTS (SELECT 1 FROM identity_presence_session ps
                                WHERE ps.user_id = u.id
                                  AND ps.identity_kind = 'CUSTOMER_ENTERPRISE'
                                  AND ps.scope_organization_id = #{enterpriseId}
                                  AND ps.status = 'OPEN'
                                  AND ps.last_signal_at &gt;= #{activeCutoff}) AS online,
                       COALESCE(p.period_seconds, 0) AS period_seconds,
                       COALESCE(t.total_seconds, 0) AS total_seconds,
                       t.last_active_at
                  FROM candidate_users cu
                  JOIN identity_user u ON u.id = cu.user_id
                  LEFT JOIN latest_membership lm ON lm.user_id = u.id
                  LEFT JOIN period_agg p ON p.user_id = u.id
                  LEFT JOIN identity_presence_total t
                         ON t.user_id = u.id
                        AND t.identity_kind = 'CUSTOMER_ENTERPRISE'
                        AND t.scope_organization_id = #{enterpriseId}
            )
            """;

    String ENTERPRISE_MEMBER_WHERE = """
            WHERE 1 = 1
            <if test="memberStatus == 'ACTIVE'">
              AND member_status = 'ACTIVE' AND raw_account_status &lt;&gt; 'CLOSED'
            </if>
            <if test="memberStatus == 'ENDED'">
              AND member_status &lt;&gt; 'ACTIVE' AND raw_account_status &lt;&gt; 'CLOSED'
            </if>
            <if test="memberStatus == 'CLOSED'">
              AND raw_account_status = 'CLOSED'
            </if>
            <if test="phone != null">
              AND (mobile = #{phone} OR login_name = #{phone})
            </if>
            <if test="exactUserId != null">
              AND user_id = #{exactUserId}
            </if>
            <if test="keywordLike != null">
              AND (display_name ILIKE #{keywordLike} ESCAPE '\\'
                   OR (raw_account_status &lt;&gt; 'CLOSED'
                       AND NOT (login_name ~ '^1[3-9][0-9]{9}$')
                       AND login_name ILIKE #{keywordLike} ESCAPE '\\')
                   OR right(CAST(user_id AS text), 4) = lower(#{rawKeyword}))
            </if>
            """;

    @Select("<script>" + ENTERPRISE_MEMBER_CTE + "SELECT count(*) FROM enriched " + ENTERPRISE_MEMBER_WHERE + "</script>")
    long countEnterpriseMembers(@Param("enterpriseId") UUID enterpriseId,
                                @Param("fromDate") LocalDate fromDate,
                                @Param("toDate") LocalDate toDate,
                                @Param("activeCutoff") OffsetDateTime activeCutoff,
                                @Param("memberStatus") String memberStatus,
                                @Param("phone") String phone,
                                @Param("exactUserId") UUID exactUserId,
                                @Param("rawKeyword") String rawKeyword,
                                @Param("keywordLike") String keywordLike);

    @Select("""
            <script>
            """ + ENTERPRISE_MEMBER_CTE + """
            SELECT user_id, display_name, login_name, mobile, raw_account_status, closing,
                   member_role, member_status, online, period_seconds, total_seconds, last_active_at
              FROM enriched
            """ + ENTERPRISE_MEMBER_WHERE + """
            <choose>
              <when test="sort == 'PERIOD_ASC'">ORDER BY period_seconds ASC, total_seconds ASC, user_id ASC</when>
              <when test="sort == 'TOTAL_DESC'">ORDER BY total_seconds DESC, period_seconds DESC, user_id ASC</when>
              <when test="sort == 'TOTAL_ASC'">ORDER BY total_seconds ASC, period_seconds ASC, user_id ASC</when>
              <when test="sort == 'LAST_ACTIVE_DESC'">ORDER BY last_active_at DESC NULLS LAST, period_seconds DESC, user_id ASC</when>
              <otherwise>ORDER BY period_seconds DESC, total_seconds DESC, user_id ASC</otherwise>
            </choose>
             LIMIT #{limit} OFFSET #{offset}
            </script>
            """)
    List<EnterpriseMemberRow> findEnterpriseMembers(@Param("enterpriseId") UUID enterpriseId,
                                                    @Param("fromDate") LocalDate fromDate,
                                                    @Param("toDate") LocalDate toDate,
                                                    @Param("activeCutoff") OffsetDateTime activeCutoff,
                                                    @Param("memberStatus") String memberStatus,
                                                    @Param("phone") String phone,
                                                    @Param("exactUserId") UUID exactUserId,
                                                    @Param("rawKeyword") String rawKeyword,
                                                    @Param("keywordLike") String keywordLike,
                                                    @Param("sort") String sort,
                                                    @Param("limit") int limit,
                                                    @Param("offset") int offset);

    // ---- 运营端看板视角 3 & 工作台看板：入驻经营机构（员工与飞手） ----

    String PROVIDER_ORG_WHERE = """
            WHERE o.organization_type = 'PROVIDER'
            <if test="filterStatus == 'ACTIVE'">
              AND o.status = 'ACTIVE'
            </if>
            <if test="filterStatus == 'DISABLED'">
              AND o.status = 'DISABLED'
            </if>
            <if test="exactOrgId != null">
              AND o.id = #{exactOrgId}
            </if>
            <if test="keywordLike != null">
              AND (o.organization_name ILIKE #{keywordLike} ESCAPE '\\'
                   OR o.organization_code ILIKE #{keywordLike} ESCAPE '\\'
                   OR o.credit_code = upper(#{rawKeyword}))
            </if>
            """;

    @Select("<script>SELECT count(*) FROM identity_organization o " + PROVIDER_ORG_WHERE + "</script>")
    long countProviderOrganizations(@Param("filterStatus") String filterStatus,
                                    @Param("exactOrgId") UUID exactOrgId,
                                    @Param("rawKeyword") String rawKeyword,
                                    @Param("keywordLike") String keywordLike);

    @Select("""
            <script>
            WITH period_agg AS (
                SELECT d.scope_organization_id AS org_id,
                       COALESCE(SUM(d.active_seconds) FILTER (WHERE d.identity_kind = 'ORG_STAFF'), 0)::bigint AS staff_period_seconds,
                       COALESCE(SUM(d.active_seconds) FILTER (WHERE d.identity_kind = 'ORG_PILOT'), 0)::bigint AS pilot_period_seconds,
                       SUM(d.active_seconds)::bigint AS period_seconds
                  FROM identity_presence_daily d
                 WHERE d.identity_kind IN ('ORG_STAFF', 'ORG_PILOT')
                   AND d.stat_date BETWEEN #{fromDate} AND #{toDate}
                 GROUP BY d.scope_organization_id
            ),
            total_agg AS (
                SELECT t.scope_organization_id AS org_id,
                       SUM(t.total_seconds)::bigint AS total_seconds,
                       MAX(t.last_active_at) AS last_active_at
                  FROM identity_presence_total t
                 WHERE t.identity_kind IN ('ORG_STAFF', 'ORG_PILOT')
                 GROUP BY t.scope_organization_id
            )
            SELECT o.id AS organization_id,
                   o.organization_code,
                   o.organization_name,
                   o.city_code,
                   o.status,
                   (EXISTS (SELECT 1 FROM identity_business_identity bi
                             WHERE bi.organization_id = o.id AND bi.kind = 'SERVICE_PROVIDER' AND bi.status = 'ACTIVE')
                    OR EXISTS (SELECT 1 FROM identity_provider_pilot pp WHERE pp.organization_id = o.id)) AS has_pilot_capability,
                   (SELECT count(*)::integer FROM identity_organization_member m
                      JOIN identity_user u ON u.id = m.user_id AND u.default_organization_id = o.id
                     WHERE m.organization_id = o.id
                       AND m.removed_at IS NULL
                       AND NOT EXISTS (SELECT 1 FROM identity_provider_pilot pp WHERE pp.user_id = u.id)) AS staff_count,
                   (SELECT count(*)::integer FROM identity_provider_pilot pp
                     WHERE pp.organization_id = o.id AND pp.removed_at IS NULL) AS pilot_count,
                   COALESCE(p.staff_period_seconds, 0) AS staff_period_seconds,
                   COALESCE(p.pilot_period_seconds, 0) AS pilot_period_seconds,
                   COALESCE(p.period_seconds, 0) AS period_seconds,
                   COALESCE(t.total_seconds, 0) AS total_seconds,
                   t.last_active_at
              FROM identity_organization o
              LEFT JOIN period_agg p ON p.org_id = o.id
              LEFT JOIN total_agg t ON t.org_id = o.id
            """ + PROVIDER_ORG_WHERE + """
            <choose>
              <when test="sort == 'PERIOD_ASC'">ORDER BY period_seconds ASC, total_seconds ASC, o.created_at DESC, o.id ASC</when>
              <when test="sort == 'TOTAL_DESC'">ORDER BY total_seconds DESC, period_seconds DESC, o.created_at DESC, o.id ASC</when>
              <when test="sort == 'TOTAL_ASC'">ORDER BY total_seconds ASC, period_seconds ASC, o.created_at DESC, o.id ASC</when>
              <when test="sort == 'LAST_ACTIVE_DESC'">ORDER BY t.last_active_at DESC NULLS LAST, period_seconds DESC, o.id ASC</when>
              <otherwise>ORDER BY period_seconds DESC, total_seconds DESC, o.created_at DESC, o.id ASC</otherwise>
            </choose>
             LIMIT #{limit} OFFSET #{offset}
            </script>
            """)
    List<ProviderOrgDurationRow> findProviderOrganizations(@Param("fromDate") LocalDate fromDate,
                                                           @Param("toDate") LocalDate toDate,
                                                           @Param("filterStatus") String filterStatus,
                                                           @Param("exactOrgId") UUID exactOrgId,
                                                           @Param("rawKeyword") String rawKeyword,
                                                           @Param("keywordLike") String keywordLike,
                                                           @Param("sort") String sort,
                                                           @Param("limit") int limit,
                                                           @Param("offset") int offset);

    @Select("""
            SELECT o.id,
                   o.organization_name,
                   (EXISTS (SELECT 1 FROM identity_business_identity bi
                             WHERE bi.organization_id = o.id AND bi.kind = 'SERVICE_PROVIDER' AND bi.status = 'ACTIVE')
                    OR EXISTS (SELECT 1 FROM identity_provider_pilot pp WHERE pp.organization_id = o.id)) AS has_pilot_capability
              FROM identity_organization o
             WHERE o.id = #{organizationId}
               AND o.organization_type = 'PROVIDER'
            """)
    ProviderHeaderRow findProviderHeader(@Param("organizationId") UUID organizationId);

    String TEAM_MEMBERS_CTE = """
            WITH roster AS (
                SELECT u.id AS user_id,
                       u.display_name,
                       u.login_name,
                       u.mobile,
                       CASE WHEN EXISTS (
                           SELECT 1 FROM identity_user_role ur
                           JOIN identity_role r ON r.id = ur.role_id
                           WHERE ur.user_id = u.id
                             AND ur.organization_id = m.organization_id
                             AND r.role_code = 'PROVIDER_ADMIN'
                             AND r.status = 'ACTIVE'
                             AND ur.valid_from &lt;= statement_timestamp()
                             AND (ur.valid_until IS NULL OR ur.valid_until &gt; statement_timestamp())
                       ) THEN 'STAFF_ADMIN' ELSE 'STAFF_NORMAL' END AS member_kind,
                       'ORG_STAFF' AS identity_kind,
                       CASE WHEN m.removed_at IS NOT NULL THEN 'REMOVED'
                            WHEN u.status = 'ACTIVE' AND m.member_status = 'ACTIVE' THEN 'ACTIVE'
                            ELSE 'DISABLED' END AS member_status,
                       u.created_at
                  FROM identity_organization_member m
                  JOIN identity_user u ON u.id = m.user_id
                 WHERE m.organization_id = #{organizationId}
                   AND u.default_organization_id = #{organizationId}
                   AND NOT EXISTS (SELECT 1 FROM identity_provider_pilot p WHERE p.user_id = u.id)
                UNION ALL
                SELECT u.id AS user_id,
                       u.display_name,
                       u.login_name,
                       u.mobile,
                       'PILOT' AS member_kind,
                       'ORG_PILOT' AS identity_kind,
                       CASE WHEN p.removed_at IS NOT NULL THEN 'REMOVED'
                            WHEN u.status = 'ACTIVE' THEN 'ACTIVE'
                            ELSE 'DISABLED' END AS member_status,
                       u.created_at
                  FROM identity_provider_pilot p
                  JOIN identity_user u ON u.id = p.user_id
                 WHERE p.organization_id = #{organizationId}
            ),
            period_agg AS (
                SELECT d.user_id, d.identity_kind, SUM(d.active_seconds)::bigint AS period_seconds
                  FROM identity_presence_daily d
                 WHERE d.scope_organization_id = #{organizationId}
                   AND d.identity_kind IN ('ORG_STAFF', 'ORG_PILOT')
                   AND d.stat_date BETWEEN #{fromDate} AND #{toDate}
                 GROUP BY d.user_id, d.identity_kind
            ),
            enriched AS (
                SELECT r.user_id,
                       r.display_name,
                       r.login_name,
                       r.mobile,
                       r.member_kind,
                       r.identity_kind,
                       r.member_status,
                       r.created_at,
                       EXISTS (SELECT 1 FROM identity_presence_session ps
                                WHERE ps.user_id = r.user_id
                                  AND ps.identity_kind = r.identity_kind
                                  AND ps.scope_organization_id = #{organizationId}
                                  AND ps.status = 'OPEN'
                                  AND ps.last_signal_at &gt;= #{activeCutoff}) AS online,
                       COALESCE(p.period_seconds, 0) AS period_seconds,
                       COALESCE(t.total_seconds, 0) AS total_seconds,
                       t.last_active_at
                  FROM roster r
                  LEFT JOIN period_agg p ON p.user_id = r.user_id AND p.identity_kind = r.identity_kind
                  LEFT JOIN identity_presence_total t
                         ON t.user_id = r.user_id
                        AND t.identity_kind = r.identity_kind
                        AND t.scope_organization_id = #{organizationId}
            )
            """;

    String TEAM_MEMBERS_WHERE = """
            WHERE 1 = 1
            <if test="memberKindFilter == 'STAFF'">
              AND identity_kind = 'ORG_STAFF'
            </if>
            <if test="memberKindFilter == 'PILOT'">
              AND identity_kind = 'ORG_PILOT'
            </if>
            <if test="memberStatusFilter != null and memberStatusFilter != 'ALL'">
              AND member_status = #{memberStatusFilter}
            </if>
            <if test="phone != null">
              AND (mobile = #{phone} OR login_name = #{phone})
            </if>
            <if test="exactUserId != null">
              AND user_id = #{exactUserId}
            </if>
            <if test="keywordLike != null">
              AND (display_name ILIKE #{keywordLike} ESCAPE '\\'
                   OR (member_status &lt;&gt; 'REMOVED'
                       AND NOT (login_name ~ '^1[3-9][0-9]{9}$')
                       AND login_name ILIKE #{keywordLike} ESCAPE '\\')
                   OR right(CAST(user_id AS text), 4) = lower(#{rawKeyword}))
            </if>
            """;

    @Select("<script>" + TEAM_MEMBERS_CTE + "SELECT count(*) FROM enriched " + TEAM_MEMBERS_WHERE + "</script>")
    long countTeamMembers(@Param("organizationId") UUID organizationId,
                          @Param("fromDate") LocalDate fromDate,
                          @Param("toDate") LocalDate toDate,
                          @Param("activeCutoff") OffsetDateTime activeCutoff,
                          @Param("memberKindFilter") String memberKindFilter,
                          @Param("memberStatusFilter") String memberStatusFilter,
                          @Param("phone") String phone,
                          @Param("exactUserId") UUID exactUserId,
                          @Param("rawKeyword") String rawKeyword,
                          @Param("keywordLike") String keywordLike);

    @Select("""
            <script>
            """ + TEAM_MEMBERS_CTE + """
            SELECT user_id, display_name, login_name, mobile, member_kind, identity_kind, member_status,
                   online, period_seconds, total_seconds, last_active_at
              FROM enriched
            """ + TEAM_MEMBERS_WHERE + """
            <choose>
              <when test="sort == 'PERIOD_ASC'">ORDER BY period_seconds ASC, total_seconds ASC, created_at ASC, user_id ASC</when>
              <when test="sort == 'TOTAL_DESC'">ORDER BY total_seconds DESC, period_seconds DESC, created_at ASC, user_id ASC</when>
              <when test="sort == 'TOTAL_ASC'">ORDER BY total_seconds ASC, period_seconds ASC, created_at ASC, user_id ASC</when>
              <when test="sort == 'LAST_ACTIVE_DESC'">ORDER BY last_active_at DESC NULLS LAST, period_seconds DESC, user_id ASC</when>
              <otherwise>ORDER BY period_seconds DESC, total_seconds DESC, created_at ASC, user_id ASC</otherwise>
            </choose>
             LIMIT #{limit} OFFSET #{offset}
            </script>
            """)
    List<TeamMemberRow> findTeamMembers(@Param("organizationId") UUID organizationId,
                                        @Param("fromDate") LocalDate fromDate,
                                        @Param("toDate") LocalDate toDate,
                                        @Param("activeCutoff") OffsetDateTime activeCutoff,
                                        @Param("memberKindFilter") String memberKindFilter,
                                        @Param("memberStatusFilter") String memberStatusFilter,
                                        @Param("phone") String phone,
                                        @Param("exactUserId") UUID exactUserId,
                                        @Param("rawKeyword") String rawKeyword,
                                        @Param("keywordLike") String keywordLike,
                                        @Param("sort") String sort,
                                        @Param("limit") int limit,
                                        @Param("offset") int offset);

    // ---- 运营端看板视角 4：平台内部人员（平台运营与平台客服） ----

    String PLATFORM_STAFF_WHERE = """
            WHERE (
                EXISTS (
                    SELECT 1 FROM identity_user_role ur
                    JOIN identity_role r ON r.id = ur.role_id
                    WHERE ur.user_id = u.id
                      AND r.role_code IN ('PLATFORM_OPERATOR', 'PLATFORM_SUPPORT')
                      AND r.status = 'ACTIVE'
                      AND ur.valid_from &lt;= statement_timestamp()
                      AND (ur.valid_until IS NULL OR ur.valid_until &gt; statement_timestamp())
                )
                OR EXISTS (
                    SELECT 1 FROM identity_managed_support_account msa WHERE msa.user_id = u.id
                )
                OR EXISTS (
                    SELECT 1 FROM identity_presence_total pt_p
                    WHERE pt_p.user_id = u.id AND pt_p.identity_kind = 'PLATFORM_STAFF'
                )
            )
            <if test="roleFilter == 'PLATFORM_OPERATOR'">
              AND EXISTS (
                  SELECT 1 FROM identity_user_role ur
                  JOIN identity_role r ON r.id = ur.role_id
                  WHERE ur.user_id = u.id
                    AND r.role_code = 'PLATFORM_OPERATOR'
                    AND r.status = 'ACTIVE'
                    AND ur.valid_from &lt;= statement_timestamp()
                    AND (ur.valid_until IS NULL OR ur.valid_until &gt; statement_timestamp())
              )
            </if>
            <if test="roleFilter == 'PLATFORM_SUPPORT'">
              AND (
                  EXISTS (
                      SELECT 1 FROM identity_user_role ur
                      JOIN identity_role r ON r.id = ur.role_id
                      WHERE ur.user_id = u.id
                        AND r.role_code = 'PLATFORM_SUPPORT'
                        AND r.status = 'ACTIVE'
                        AND ur.valid_from &lt;= statement_timestamp()
                        AND (ur.valid_until IS NULL OR ur.valid_until &gt; statement_timestamp())
                  )
                  OR EXISTS (
                      SELECT 1 FROM identity_managed_support_account msa WHERE msa.user_id = u.id
                  )
              )
            </if>
            <if test="filterStatus == 'ACTIVE'">
              AND u.status = 'ACTIVE'
            </if>
            <if test="filterStatus == 'DISABLED'">
              AND u.status &lt;&gt; 'ACTIVE'
            </if>
            <if test="phone != null">
              AND (u.mobile = #{phone} OR u.login_name = #{phone})
            </if>
            <if test="exactUserId != null">
              AND u.id = #{exactUserId}
            </if>
            <if test="keywordLike != null">
              AND (u.display_name ILIKE #{keywordLike} ESCAPE '\\'
                   OR (u.status &lt;&gt; 'CLOSED'
                       AND NOT (u.login_name ~ '^1[3-9][0-9]{9}$')
                       AND u.login_name ILIKE #{keywordLike} ESCAPE '\\')
                   OR right(CAST(u.id AS text), 4) = lower(#{rawKeyword}))
            </if>
            """;

    @Select("<script>SELECT count(*) FROM identity_user u " + PLATFORM_STAFF_WHERE + "</script>")
    long countPlatformStaff(@Param("roleFilter") String roleFilter,
                            @Param("filterStatus") String filterStatus,
                            @Param("phone") String phone,
                            @Param("exactUserId") UUID exactUserId,
                            @Param("rawKeyword") String rawKeyword,
                            @Param("keywordLike") String keywordLike);

    @Select("""
            <script>
            WITH period_agg AS (
                SELECT d.user_id, SUM(d.active_seconds)::bigint AS period_seconds
                  FROM identity_presence_daily d
                 WHERE d.identity_kind = 'PLATFORM_STAFF'
                   AND d.stat_date BETWEEN #{fromDate} AND #{toDate}
                 GROUP BY d.user_id
            )
            SELECT u.id AS user_id,
                   u.display_name,
                   u.login_name,
                   u.mobile,
                   u.status,
                   EXISTS (
                       SELECT 1 FROM identity_user_role ur
                       JOIN identity_role r ON r.id = ur.role_id
                       WHERE ur.user_id = u.id
                         AND r.role_code = 'PLATFORM_OPERATOR'
                         AND r.status = 'ACTIVE'
                         AND ur.valid_from &lt;= statement_timestamp()
                         AND (ur.valid_until IS NULL OR ur.valid_until &gt; statement_timestamp())
                   ) AS has_operator_role,
                   (EXISTS (
                       SELECT 1 FROM identity_user_role ur
                       JOIN identity_role r ON r.id = ur.role_id
                       WHERE ur.user_id = u.id
                         AND r.role_code = 'PLATFORM_SUPPORT'
                         AND r.status = 'ACTIVE'
                         AND ur.valid_from &lt;= statement_timestamp()
                         AND (ur.valid_until IS NULL OR ur.valid_until &gt; statement_timestamp())
                   ) OR EXISTS (
                       SELECT 1 FROM identity_managed_support_account msa WHERE msa.user_id = u.id
                   )) AS has_support_role,
                   EXISTS (SELECT 1 FROM identity_presence_session ps
                            WHERE ps.user_id = u.id
                              AND ps.identity_kind = 'PLATFORM_STAFF'
                              AND ps.status = 'OPEN'
                              AND ps.last_signal_at &gt;= #{activeCutoff}) AS online,
                   COALESCE(p.period_seconds, 0) AS period_seconds,
                   COALESCE(t.total_seconds, 0) AS total_seconds,
                   t.last_active_at
              FROM identity_user u
              LEFT JOIN period_agg p ON p.user_id = u.id
              LEFT JOIN identity_presence_total t
                     ON t.user_id = u.id
                    AND t.identity_kind = 'PLATFORM_STAFF'
                    AND t.scope_key = '00000000-0000-0000-0000-000000000000'::uuid
            """ + PLATFORM_STAFF_WHERE + """
            <choose>
              <when test="sort == 'PERIOD_ASC'">ORDER BY period_seconds ASC, total_seconds ASC, u.created_at ASC, u.id ASC</when>
              <when test="sort == 'TOTAL_DESC'">ORDER BY total_seconds DESC, period_seconds DESC, u.created_at ASC, u.id ASC</when>
              <when test="sort == 'TOTAL_ASC'">ORDER BY total_seconds ASC, period_seconds ASC, u.created_at ASC, u.id ASC</when>
              <when test="sort == 'LAST_ACTIVE_DESC'">ORDER BY t.last_active_at DESC NULLS LAST, period_seconds DESC, u.id ASC</when>
              <otherwise>ORDER BY period_seconds DESC, total_seconds DESC, u.created_at ASC, u.id ASC</otherwise>
            </choose>
             LIMIT #{limit} OFFSET #{offset}
            </script>
            """)
    List<PlatformStaffRow> findPlatformStaff(@Param("fromDate") LocalDate fromDate,
                                             @Param("toDate") LocalDate toDate,
                                             @Param("activeCutoff") OffsetDateTime activeCutoff,
                                             @Param("roleFilter") String roleFilter,
                                             @Param("filterStatus") String filterStatus,
                                             @Param("phone") String phone,
                                             @Param("exactUserId") UUID exactUserId,
                                             @Param("rawKeyword") String rawKeyword,
                                             @Param("keywordLike") String keywordLike,
                                             @Param("sort") String sort,
                                             @Param("limit") int limit,
                                             @Param("offset") int offset);

    // ---- 单人下钻（按日汇总 + 每次上下线流水） ----

    @Select("SELECT id, display_name, status FROM identity_user WHERE id = #{userId}")
    UserHeaderRow findUserHeader(@Param("userId") UUID userId);

    @Select("""
            SELECT CASE WHEN EXISTS (SELECT 1 FROM identity_provider_pilot p
                                      WHERE p.organization_id = #{organizationId} AND p.user_id = #{userId})
                        THEN 'ORG_PILOT'
                        WHEN EXISTS (SELECT 1 FROM identity_organization_member m
                                      JOIN identity_user u ON u.id = m.user_id
                                     WHERE m.organization_id = #{organizationId}
                                       AND m.user_id = #{userId}
                                       AND u.default_organization_id = #{organizationId})
                        THEN 'ORG_STAFF'
                        ELSE NULL END
            """)
    String findProviderMemberIdentityKind(@Param("organizationId") UUID organizationId,
                                          @Param("userId") UUID userId);

    @Select("""
            SELECT count(*)
              FROM identity_presence_daily
             WHERE user_id = #{userId}
               AND identity_kind = #{identityKind}
               AND scope_key = #{scopeKey}
               AND stat_date BETWEEN #{fromDate} AND #{toDate}
            """)
    long countSubjectDaily(@Param("userId") UUID userId,
                           @Param("identityKind") String identityKind,
                           @Param("scopeKey") UUID scopeKey,
                           @Param("fromDate") LocalDate fromDate,
                           @Param("toDate") LocalDate toDate);

    @Select("""
            SELECT stat_date, active_seconds, session_count, last_active_at
              FROM identity_presence_daily
             WHERE user_id = #{userId}
               AND identity_kind = #{identityKind}
               AND scope_key = #{scopeKey}
               AND stat_date BETWEEN #{fromDate} AND #{toDate}
             ORDER BY stat_date DESC
             LIMIT #{limit} OFFSET #{offset}
            """)
    List<DailyRow> findSubjectDaily(@Param("userId") UUID userId,
                                    @Param("identityKind") String identityKind,
                                    @Param("scopeKey") UUID scopeKey,
                                    @Param("fromDate") LocalDate fromDate,
                                    @Param("toDate") LocalDate toDate,
                                    @Param("limit") int limit,
                                    @Param("offset") int offset);

    @Select("""
            SELECT count(*)
              FROM identity_presence_session
             WHERE user_id = #{userId}
               AND identity_kind = #{identityKind}
               AND scope_key = #{scopeKey}
               AND started_at < #{rangeEndExclusive}
               AND (ended_at > #{rangeStartInclusive} OR started_at >= #{rangeStartInclusive})
            """)
    long countSubjectSessions(@Param("userId") UUID userId,
                              @Param("identityKind") String identityKind,
                              @Param("scopeKey") UUID scopeKey,
                              @Param("rangeStartInclusive") OffsetDateTime rangeStartInclusive,
                              @Param("rangeEndExclusive") OffsetDateTime rangeEndExclusive);

    @Select("""
            SELECT id, terminal, status, end_reason, started_at, last_signal_at, ended_at, duration_seconds
              FROM identity_presence_session
             WHERE user_id = #{userId}
               AND identity_kind = #{identityKind}
               AND scope_key = #{scopeKey}
               AND started_at < #{rangeEndExclusive}
               AND (ended_at > #{rangeStartInclusive} OR started_at >= #{rangeStartInclusive})
             ORDER BY started_at DESC, id DESC
             LIMIT #{limit} OFFSET #{offset}
            """)
    List<SessionLogRow> findSubjectSessions(@Param("userId") UUID userId,
                                            @Param("identityKind") String identityKind,
                                            @Param("scopeKey") UUID scopeKey,
                                            @Param("rangeStartInclusive") OffsetDateTime rangeStartInclusive,
                                            @Param("rangeEndExclusive") OffsetDateTime rangeEndExclusive,
                                            @Param("limit") int limit,
                                            @Param("offset") int offset);

    @Insert("""
            INSERT INTO identity_auth_audit (
                actor_user_id, action_code, target_type, target_id, organization_id, request_id, result_code, occurred_at
            )
            VALUES (
                #{actorId}, 'OPS_VIEW_ONLINE_DURATION', 'USER', #{targetUserId},
                CAST(#{scopeOrganizationId} AS uuid), #{requestId}, 'VIEWED', #{at}
            )
            """)
    int insertViewAudit(@Param("actorId") UUID actorId,
                        @Param("targetUserId") UUID targetUserId,
                        @Param("scopeOrganizationId") UUID scopeOrganizationId,
                        @Param("requestId") String requestId,
                        @Param("at") OffsetDateTime at);

    // ---- Row records ----

    record SubjectContextRow(
            UUID userId,
            String displayName,
            String status,
            UUID defaultOrganizationId,
            String defaultOrganizationType,
            String defaultOrganizationStatus,
            boolean activeDefaultMember,
            boolean activePilot,
            boolean hasProviderOperator,
            boolean hasCustomer,
            boolean hasPlatformRole
    ) {
    }

    record OpenSessionRow(
            UUID id,
            UUID userId,
            String identityKind,
            UUID scopeOrganizationId,
            UUID scopeKey,
            String terminal,
            String clientInstanceId,
            UUID loginSessionId,
            String status,
            OffsetDateTime startedAt,
            OffsetDateTime lastSignalAt,
            OffsetDateTime endedAt,
            int durationSeconds
    ) {
    }

    record IntervalRow(OffsetDateTime startedAt, OffsetDateTime endedAt) {
    }

    record PersonalCustomerRow(
            UUID userId,
            String displayName,
            String loginName,
            String mobile,
            String status,
            boolean closing,
            boolean online,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    record EnterpriseDurationRow(
            UUID enterpriseId,
            String enterpriseName,
            String creditCode,
            String cityCode,
            String status,
            int activeMemberCount,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    record OrgNameRow(UUID id, String organizationName) {
    }

    record EnterpriseMemberRow(
            UUID userId,
            String displayName,
            String loginName,
            String mobile,
            String rawAccountStatus,
            boolean closing,
            String memberRole,
            String memberStatus,
            boolean online,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    record ProviderOrgDurationRow(
            UUID organizationId,
            String organizationCode,
            String organizationName,
            String cityCode,
            String status,
            boolean hasPilotCapability,
            int staffCount,
            int pilotCount,
            long staffPeriodSeconds,
            long pilotPeriodSeconds,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    record ProviderHeaderRow(UUID id, String organizationName, boolean hasPilotCapability) {
    }

    record TeamMemberRow(
            UUID userId,
            String displayName,
            String loginName,
            String mobile,
            String memberKind,
            String identityKind,
            String memberStatus,
            boolean online,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    record PlatformStaffRow(
            UUID userId,
            String displayName,
            String loginName,
            String mobile,
            String status,
            boolean hasOperatorRole,
            boolean hasSupportRole,
            boolean online,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    record UserHeaderRow(UUID id, String displayName, String status) {
    }

    record DailyRow(LocalDate statDate, int activeSeconds, int sessionCount, OffsetDateTime lastActiveAt) {
    }

    record SessionLogRow(
            UUID id,
            String terminal,
            String status,
            String endReason,
            OffsetDateTime startedAt,
            OffsetDateTime lastSignalAt,
            OffsetDateTime endedAt,
            int durationSeconds
    ) {
    }
}
