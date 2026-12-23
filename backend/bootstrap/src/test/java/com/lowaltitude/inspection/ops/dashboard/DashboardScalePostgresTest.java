package com.lowaltitude.inspection.ops.dashboard;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.OpsOrganizationEntry;
import com.lowaltitude.inspection.identity.domain.OpsStatsExclusion;
import com.lowaltitude.inspection.identity.infrastructure.persistence.IdentityOpsStatsMapper;
import com.lowaltitude.inspection.infrastructure.persistence.InspectionOpsStatsMapper;
import com.lowaltitude.inspection.infrastructure.persistence.PostgresUuidTypeHandler;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallOpsStatsMapper;
import com.lowaltitude.inspection.proservice.infrastructure.persistence.ProServiceOpsStatsMapper;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/** 仅在已迁移的隔离测试库验证真实映射和业务身份。测试事务始终回滚。 */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL", matches = ".+")
class DashboardScalePostgresTest {

    @Test
    void autoOpeningDoesNotGrantASecondBusinessRoleAndUpdatesDoNotResetApprovalDate() throws SQLException {
        var source = new UnpooledDataSource("org.postgresql.Driver", System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var config = new Configuration(new Environment("dashboard", new JdbcTransactionFactory(), source));
        config.setMapUnderscoreToCamelCase(true);
        config.getTypeHandlerRegistry().register(PostgresUuidTypeHandler.class);
        config.addMapper(IdentityOpsStatsMapper.class);
        config.addMapper(InspectionOpsStatsMapper.class);
        config.addMapper(ProServiceOpsStatsMapper.class);
        config.addMapper(MallOpsStatsMapper.class);
        try (var session = new SqlSessionFactoryBuilder().build(config).openSession(false)) {
            Connection db = session.getConnection();
            assertThat(db.getCatalog()).matches("inspection_e2e(_[a-z0-9_]+)?");
            try {
                UUID user = UUID.randomUUID();
                UUID org = UUID.randomUUID();
                var exclude = new OpsStatsExclusion(Set.of(user), Set.of(org));
                var identity = session.getMapper(IdentityOpsStatsMapper.class);
                var inspection = session.getMapper(InspectionOpsStatsMapper.class);
                var pro = session.getMapper(ProServiceOpsStatsMapper.class);
                var mall = session.getMapper(MallOpsStatsMapper.class);
                write(db, "INSERT INTO identity_user(id,login_name,display_name,password_hash) VALUES (?,?,'运营测试','!')",
                        user, "scale-" + user);
                write(db, "INSERT INTO identity_user_role(user_id,role_id) SELECT ?,id FROM identity_role WHERE role_code='CUSTOMER'", user);
                write(db, """
                        INSERT INTO identity_login_session(user_id,device_name,platform,city_code,login_method,signed_in_at,last_active_at)
                        SELECT ?, '测试设备','H5',city,'PASSWORD',now() - age * interval '1 day',now()
                        FROM (VALUES ('990121',3),('990122',2),('990122',1),(NULL,0)) s(city,age)
                        """, user);
                assertThat(identity.customersByCity(10000, OpsStatsExclusion.NONE))
                        .contains(new IdentityOpsStatsMapper.CityRow("990122", 1))
                        .doesNotContain(new IdentityOpsStatsMapper.CityRow("990121", 1));
                assertThat(identity.customersByCity(10000, exclude))
                        .doesNotContain(new IdentityOpsStatsMapper.CityRow("990122", 1));
                write(db, """
                        INSERT INTO identity_organization(id,organization_code,organization_name,organization_type,
                            qualification_reviewed_at,city_code) VALUES (?,?,'运营测试','PROVIDER',now(),'370500')
                        """, org, "SCALE-" + org);
                write(db, "INSERT INTO inspection_provider_profile(provider_id,logo_asset_code) VALUES (?,'TEST')", org);
                write(db, """
                        INSERT INTO mall_merchant_profile(organization_id,business_entity,submission_id,approved_at,approved_by,created_at)
                        VALUES (?,'运营测试',gen_random_uuid(),now(),?,'2026-10-01 16:30Z')
                        """, org, user);
                assertThat(identity.qualifiedOrganizations(OpsStatsExclusion.NONE))
                        .contains(new IdentityOpsStatsMapper.QualifiedOrganization(org, "370500"));
                assertThat(mall.entries(OpsStatsExclusion.NONE))
                        .contains(new OpsOrganizationEntry(org, LocalDate.of(2026, 10, 2)));
                assertThat(inspection.entries(OpsStatsExclusion.NONE)).extracting(OpsOrganizationEntry::organizationId)
                        .doesNotContain(org);
                assertThat(pro.entries(OpsStatsExclusion.NONE)).extracting(OpsOrganizationEntry::organizationId)
                        .doesNotContain(org);
                write(db, """
                        INSERT INTO pro_provider_profile(provider_id,status,submitted_legal_entity,submitted_service_modes,
                            submitted_by,submitted_at,published_legal_entity,published_service_modes,published_deliverables)
                        VALUES (?,'PENDING','新版','上门',?,now(),'已审版','上门','报告')
                        """, org, user);
                write(db, """
                        INSERT INTO pro_provider_profile_change(provider_id,action,summary,operator_id,operator_name,changed_at)
                        VALUES (?,'APPROVE','首次',?,'测试','2026-10-02 16:05Z'),(?,'APPROVE','复审',?,'测试','2026-10-10 16:05Z')
                        """, org, user, org, user);
                session.clearCache();
                assertThat(pro.entries(OpsStatsExclusion.NONE))
                        .contains(new OpsOrganizationEntry(org, LocalDate.of(2026, 10, 3)));
                assertThat(pro.entries(exclude)).extracting(OpsOrganizationEntry::organizationId).doesNotContain(org);
                assertThat(mall.entries(exclude)).extracting(OpsOrganizationEntry::organizationId).doesNotContain(org);
                write(db, "UPDATE identity_organization SET listing_suspended=true WHERE id=?", org);
                session.clearCache();
                assertThat(identity.qualifiedOrganizations(OpsStatsExclusion.NONE))
                        .extracting(IdentityOpsStatsMapper.QualifiedOrganization::organizationId).doesNotContain(org);
            } finally {
                session.rollback(true);
            }
        }
    }

    private static void write(Connection db, String sql, Object... args) throws SQLException {
        try (var statement = db.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) {
                statement.setObject(i + 1, args[i]);
            }
            statement.executeUpdate();
        }
    }
}
