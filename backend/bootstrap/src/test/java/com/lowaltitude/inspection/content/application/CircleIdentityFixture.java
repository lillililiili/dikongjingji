package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;

import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.transaction.support.TransactionTemplate;

/** PostgreSQL 事务内只复制必要的空表结构，角色及测试账号独立建立。不读取现有用户，不保留试验数据。 */
final class CircleIdentityFixture {
    private CircleIdentityFixture() {}

    static void isolated(Consumer<JdbcTemplate> run) {
        var source = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var db = new JdbcTemplate(source);
        new TransactionTemplate(new DataSourceTransactionManager(source)).executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            assertThat(db.queryForObject("SELECT current_database()", String.class)).startsWith("inspection_e2e_");
            String schema = "circle_identity_" + UUID.randomUUID().toString().replace("-", "");
            db.execute("CREATE SCHEMA " + schema);
            db.execute("SET LOCAL search_path TO " + schema);
            for (String table : List.of("identity_user", "identity_organization", "identity_provider_pilot",
                    "identity_organization_member", "identity_login_session", "identity_role", "identity_permission",
                    "identity_role_permission", "identity_user_role", "platform_city")) {
                db.execute("CREATE TABLE " + table + " (LIKE public." + table + " INCLUDING ALL)");
            }
            new ResourceDatabasePopulator(new ClassPathResource("db/migration/content/V032__circle.sql")).execute(source);
            new ResourceDatabasePopulator(new ClassPathResource("db/migration/content/V033__circle_messages.sql")).execute(source);
            new ResourceDatabasePopulator(new ClassPathResource("db/migration/content/V034__circle_private.sql")).execute(source);
            db.update("""
                    INSERT INTO identity_role(role_code,role_name,scope_type)
                    VALUES ('CUSTOMER','客户','GLOBAL'), ('PROVIDER_PILOT','飞手','ORGANIZATION')
                    """);
            db.update("INSERT INTO identity_permission(permission_code,permission_name) VALUES ('inspection.pilot.work','飞手工作')");
            db.update("""
                    INSERT INTO identity_role_permission(role_id,permission_id)
                    SELECT r.id,p.id FROM identity_role r CROSS JOIN identity_permission p WHERE r.role_code='PROVIDER_PILOT'
                    """);
            db.update("""
                    INSERT INTO platform_city(city_code,city_name,city_pinyin,city_initials,province_code,province_name,
                            province_pinyin,province_initials,service_status)
                    VALUES ('370100','济南市','jinan','jn','370000','山东省','shandong','sd','OPEN')
                    """);
            run.accept(db);
        });
    }

    static CurrentSubject account(JdbcTemplate db, boolean pilot) {
        UUID account = UUID.randomUUID(), organization = UUID.randomUUID();
        db.update("""
                INSERT INTO identity_organization(id,organization_code,organization_name,organization_type)
                VALUES (?,?,'测试机构',?)
                """, organization, organization.toString(), pilot ? "PROVIDER" : "CUSTOMER");
        db.update("""
                INSERT INTO identity_user(id,login_name,display_name,password_hash,default_organization_id)
                VALUES (?,?,'测试用户','!',?)
                """, account, account.toString(), organization);
        db.update("INSERT INTO identity_organization_member(organization_id,user_id) VALUES (?,?)", organization, account);
        db.update("INSERT INTO identity_user_role(user_id,role_id) SELECT ?,id FROM identity_role WHERE role_code='CUSTOMER'",
                account);
        if (pilot) {
            db.update("""
                    INSERT INTO identity_user_role(user_id,role_id,organization_id)
                    SELECT ?,id,? FROM identity_role WHERE role_code='PROVIDER_PILOT'
                    """, account, organization);
            db.update("""
                    INSERT INTO identity_provider_pilot(user_id,organization_id,license_type,license_number_ciphertext,license_valid_until)
                    VALUES (?,?,'测试','!',(now() AT TIME ZONE 'Asia/Shanghai')::date)
                    """, account, organization);
        }
        return new CurrentSubject(account, pilot ? Set.of("CUSTOMER", "PROVIDER_PILOT") : Set.of("CUSTOMER"),
                organization, pilot ? Set.of("inspection.pilot.work") : Set.of(), 0);
    }

    static TestingAuthenticationToken auth(Object principal) {
        return new TestingAuthenticationToken(principal, null, "ROLE_TEST");
    }

    static UUID profile(JdbcTemplate db, UUID account, boolean pilot) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO circle_profile(id,account_id,identity_kind) VALUES (?,?,?)",
                id, account, pilot ? "PILOT" : "CUSTOMER");
        return id;
    }
}
