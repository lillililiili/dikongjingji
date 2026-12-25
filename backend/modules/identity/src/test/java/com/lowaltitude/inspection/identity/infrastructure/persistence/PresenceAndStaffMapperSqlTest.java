package com.lowaltitude.inspection.identity.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Method;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

/**
 * 使用真实的 MyBatis Configuration + XMLLanguageDriver 解析 PresenceMapper 与 ProviderStaffMapper 的全部注解 SQL，
 * 并驱动所有 <script> 动态分支生成最终 BoundSql，防止未转义的 XML 字符（如裸 <=）、OGNL 表达式错误或 SQL 拼接粘连漏检。
 */
class PresenceAndStaffMapperSqlTest {

    @Test
    void mybatisParsesAllMapperAnnotationsAndDynamicScriptBranchesCleanly() {
        Configuration configuration = new Configuration();
        configuration.addMapper(PresenceMapper.class);
        configuration.addMapper(ProviderStaffMapper.class);
        configuration.addMapper(OrganizationOnboardingMapper.class);

        for (Class<?> mapperType : List.of(PresenceMapper.class, ProviderStaffMapper.class)) {
            for (Method method : mapperType.getDeclaredMethods()) {
                String statementId = mapperType.getName() + "." + method.getName();
                assertThat(configuration.hasStatement(statementId))
                        .as("MappedStatement exists for " + statementId)
                        .isTrue();
                MappedStatement ms = configuration.getMappedStatement(statementId);
                BoundSql boundSql = ms.getBoundSql(sampleParameters());
                assertCleanSql(statementId, boundSql.getSql());
            }
        }

        // 覆盖所有 <if> 与 <choose>/<when> 动态分支，确保 OGNL 表达式求值和展开后的 SQL 均无误
        for (String status : List.of("ALL", "ACTIVE", "CLOSING", "CLOSED", "ABNORMAL", "DISABLED")) {
            for (String sort : List.of("PERIOD_DESC", "PERIOD_ASC", "TOTAL_DESC", "TOTAL_ASC", "LAST_ACTIVE_DESC")) {
                Map<String, Object> params = sampleParameters();
                params.put("filterStatus", status);
                params.put("memberStatus", "ENDED");
                params.put("memberKindFilter", "STAFF");
                params.put("memberStatusFilter", "REMOVED");
                params.put("roleFilter", "PLATFORM_SUPPORT");
                params.put("sort", sort);

                for (String method : List.of(
                        "countPersonalCustomers", "findPersonalCustomers",
                        "countEnterprises", "findEnterprises",
                        "countEnterpriseMembers", "findEnterpriseMembers",
                        "countProviderOrganizations", "findProviderOrganizations",
                        "countTeamMembers", "findTeamMembers",
                        "countPlatformStaff", "findPlatformStaff")) {
                    String id = PresenceMapper.class.getName() + "." + method;
                    BoundSql bound = configuration.getMappedStatement(id).getBoundSql(params);
                    assertCleanSql(id + "[" + status + "," + sort + "]", bound.getSql());
                }
            }
        }
    }

    private static Map<String, Object> sampleParameters() {
        Map<String, Object> params = new HashMap<>();
        UUID id = UUID.fromString("11111111-1111-4111-8111-111111111111");
        OffsetDateTime now = OffsetDateTime.parse("2026-12-25T04:00:00Z");
        LocalDate date = LocalDate.of(2026, 12, 25);

        params.put("userId", id);
        params.put("actorId", id);
        params.put("targetUserId", id);
        params.put("excludedUserId", id);
        params.put("organizationId", id);
        params.put("enterpriseId", id);
        params.put("scopeOrganizationId", id);
        params.put("scopeKey", id);
        params.put("sessionId", id);
        params.put("loginSessionId", id);
        params.put("commandKey", id);
        params.put("resourceId", id);
        params.put("exactUserId", id);
        params.put("exactOrgId", id);

        params.put("clientInstanceId", "mob-12345678");
        params.put("identityKind", "CUSTOMER_PERSONAL");
        params.put("terminal", "CUSTOMER_ANDROID");
        params.put("endReason", "FOREGROUND_LEAVE");
        params.put("roleCode", "PROVIDER_ADMIN");
        params.put("loginName", "staff_01");
        params.put("displayName", "员工甲");
        params.put("passwordHash", "$2a$10$hash");
        params.put("commandHash", "a".repeat(64));
        params.put("status", "ACTIVE");
        params.put("action", "STAFF_CREATE");
        params.put("detail", "详情");
        params.put("operatorId", id);
        params.put("operatorName", "管理员");
        params.put("requestId", "req-1");
        params.put("filterStatus", "ACTIVE");
        params.put("memberStatus", "ACTIVE");
        params.put("memberKindFilter", "PILOT");
        params.put("memberStatusFilter", "ACTIVE");
        params.put("roleFilter", "PLATFORM_OPERATOR");
        params.put("phone", "13800001111");
        params.put("rawKeyword", "测试");
        params.put("keywordLike", "%测试%");
        params.put("sort", "PERIOD_DESC");

        params.put("at", now);
        params.put("now", now);
        params.put("endedAt", now);
        params.put("updatedAt", now);
        params.put("expiredBefore", now);
        params.put("dayStart", now);
        params.put("dayEnd", now.plusDays(1));
        params.put("lastActiveAt", now);
        params.put("activeCutoff", now);
        params.put("rangeStartInclusive", now);
        params.put("rangeEndExclusive", now.plusDays(1));
        params.put("statDate", date);
        params.put("fromDate", date);
        params.put("toDate", date);

        params.put("activeSeconds", 120);
        params.put("sessionCount", 2);
        params.put("deltaSeconds", 120L);
        params.put("expectedVersion", 0);
        params.put("bumpToken", true);
        params.put("limit", 20);
        params.put("offset", 0);
        return params;
    }

    private static void assertCleanSql(String label, String sql) {
        assertThat(sql).as(label)
                .isNotBlank()
                .doesNotContain("${")
                .doesNotContain("&lt;")
                .doesNotContain("&gt;")
                .doesNotContain("<if")
                .doesNotContain("<choose")
                .doesNotContain("</script>")
                .doesNotContainPattern("[0-9a-z_)]FROM ")
                .doesNotContainPattern("[0-9a-z_)]WHERE ")
                .doesNotContainPattern("[0-9a-z_)]ORDER BY")
                .doesNotContainPattern("[0-9a-z_)]LIMIT ");
    }
}
