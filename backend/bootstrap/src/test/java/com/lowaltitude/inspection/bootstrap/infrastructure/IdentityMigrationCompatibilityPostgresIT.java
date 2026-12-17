package com.lowaltitude.inspection.bootstrap.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.List;
import java.util.UUID;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

class IdentityMigrationCompatibilityPostgresIT {
    private final String schema = "identitycompat_" + UUID.randomUUID().toString().replace("-", "");
    private final ModuleFlywayFactory factory = new ModuleFlywayFactory();
    private JdbcTemplate admin;
    private JdbcTemplate db;
    private DataSource source;
    @TempDir Path scripts;

    @BeforeEach void createOwnSchema() {
        String database = System.getenv("E2E_PG_DATABASE");
        assertThat(database).matches("inspection_e2e(?:_[a-z0-9_]+)?");
        String url = "jdbc:postgresql://127.0.0.1:15438/" + database;
        String password = System.getenv("E2E_DATABASE_PASSWORD");
        admin = new JdbcTemplate(new DriverManagerDataSource(url, "inspection_e2e", password));
        admin.execute("CREATE SCHEMA " + schema);
        source = new DriverManagerDataSource(url + "?currentSchema=" + schema, "inspection_e2e", password);
        db = new JdbcTemplate(source);
    }

    @AfterEach void closeOwnSchema() {
        if (admin != null) admin.execute("DROP SCHEMA " + schema + " CASCADE");
    }

    private Flyway startup() {
        return new ModuleFlywayConfiguration().identityFlyway(factory, source);
    }

    private List<String> history(int through) {
        return db.queryForList("""
                SELECT row_to_json(h)::text FROM flyway_history_identity h
                WHERE version::int <= ? ORDER BY installed_rank
                """, String.class, through);
    }

    // 用本次构建携带的迁移确定最后一个版本，虚拟的下一版不能与正式脚本重号。
    private int installOldRelease(int through, boolean unknownChecksum) throws Exception {
        int latest = 0;
        for (var resource : new PathMatchingResourcePatternResolver().getResources("classpath*:db/migration/identity/V*.sql")) {
            String canonical = resource.getFilename();
            latest = Math.max(latest, Integer.parseInt(canonical.substring(1, canonical.indexOf("__"))));
            String filename = canonical;
            if (canonical.startsWith("V013__")) continue;
            if (canonical.startsWith("V014__")) filename = canonical.replace("V014__", "V013__");
            if (canonical.startsWith("V015__")) filename = canonical.replace("V015__", "V014__");
            if (canonical.startsWith("V016__")) filename = canonical.replace("V016__", "V015__");
            try (var input = resource.getInputStream()) {
                Files.copy(input, scripts.resolve(filename));
            }
            if (unknownChecksum && filename.startsWith("V013__")) {
                Files.writeString(scripts.resolve(filename), "\n-- hypothetical unrecognized release\n", StandardOpenOption.APPEND);
            }
        }
        Flyway.configure().dataSource(source).table("flyway_history_identity").target(Integer.toString(through))
                .locations("filesystem:" + scripts.toAbsolutePath()).load().migrate();
        assertThat(latest).isGreaterThanOrEqualTo(21);
        return latest;
    }

    @ParameterizedTest @ValueSource(ints = {13, 14, 15})
    void upgradesAReleasedPrefixWithoutChangingItsHistoryOrApplicantInformation(int through) throws Exception {
        int latest = installOldRelease(through, false);
        var before = history(through);
        UUID reviewer = db.queryForObject("""
                INSERT INTO identity_user(login_name,display_name,password_hash)
                VALUES ('tester','审核人','!') RETURNING id
                """, UUID.class);
        UUID shop = db.queryForObject("""
                INSERT INTO identity_organization(organization_code,organization_name,organization_type,signup_request_signature)
                VALUES ('pending-shop','迁移前的申请','PROVIDER', repeat('a',64)) RETURNING id
                """, UUID.class);
        db.update("""
                INSERT INTO identity_organization_qualification
                (organization_id,subject_name,license_number,status,submitted_at,submitted_by)
                VALUES (?, '原申请主体','911101000000000001','SUBMITTED',now(),?)
                """, shop, reviewer);
        db.update("""
                INSERT INTO identity_organization(organization_code,organization_name,organization_type)
                VALUES ('historical-shop','既有经营机构','PROVIDER')
                """);

        assertThat(startup().migrate().migrationsExecuted).isEqualTo(latest - through);
        assertThat(db.queryForObject("SELECT script FROM flyway_history_identity WHERE version='021'", String.class))
                .isEqualTo("V021__provider_pilot_removal.sql");
        assertThat(history(through)).isEqualTo(before);
        assertThat(db.queryForObject("SELECT listing_suspended FROM identity_organization WHERE id=?", Boolean.class, shop)).isTrue();
        assertThat(db.queryForObject("SELECT signup_request_signature FROM identity_organization WHERE id=?", String.class, shop))
                .isEqualTo("a".repeat(64));
        assertThat(db.queryForObject("SELECT listing_suspended FROM identity_organization WHERE organization_code='historical-shop'",
                Boolean.class)).isFalse();
        assertThat(db.queryForObject("SELECT script FROM flyway_history_identity WHERE version='016'", String.class))
                .isEqualTo("V016__identity_listing_suspended.sql");
        var after = history(latest);
        assertThat(startup().migrate().migrationsExecuted).isZero();
        assertThat(history(latest)).isEqualTo(after);
    }

    @Test void emptyAndCanonicalDatabasesUseMainlineIdentityVersions() {
        assertThat(startup().migrate().migrationsExecuted).isGreaterThanOrEqualTo(16);
        assertThat(db.queryForObject("SELECT script FROM flyway_history_identity WHERE version='013'", String.class))
                .isEqualTo("V013__identity_listing_suspended.sql");
        var before = history(16);
        factory.identity(source).validate();
        assertThat(startup().migrate().migrationsExecuted).isZero();
        assertThat(history(16)).isEqualTo(before);
    }

    @Test void onlyUnambiguousLegacySubjectsGetACanonicalCode() {
        Flyway.configure().dataSource(source).table("flyway_history_identity").target("19")
                .locations("classpath:db/migration/identity").load().migrate();
        UUID user = db.queryForObject("INSERT INTO identity_user(login_name,display_name,password_hash) "
                + "VALUES ('legacy-buyer','旧成员','!') RETURNING id", UUID.class);
        UUID buyer = oldBuyer("one", "911101000000000001", user);
        UUID duplicate = oldBuyer("two", "911101000000000002", user);
        UUID other = db.queryForObject("INSERT INTO identity_organization(organization_code,organization_name,organization_type)"
                + " VALUES ('another','同名历史档','PROVIDER') RETURNING id", UUID.class);
        db.update("INSERT INTO identity_organization_qualification(organization_id,subject_name,license_number,status)"
                + " VALUES (?,'同名历史档','911101000000000002','NOT_SUBMITTED')", other);
        startup().migrate();
        assertThat(db.queryForObject("SELECT credit_code FROM identity_organization WHERE id=?",String.class,buyer))
                .isEqualTo("911101000000000001");
        assertThat(db.queryForList("SELECT id FROM identity_organization WHERE credit_code IS NULL",UUID.class))
                .contains(duplicate, other);
        assertThat(db.queryForList("SELECT organization_id FROM identity_organization_credit_candidate "
                + "WHERE credit_code='911101000000000002'", UUID.class)).containsExactlyInAnyOrder(duplicate, other);
        assertThat(db.queryForObject("SELECT count(*) FROM identity_enterprise_member", Integer.class)).isEqualTo(2);
    }

    private UUID oldBuyer(String code, String credit, UUID user) {
        UUID org = db.queryForObject("INSERT INTO identity_organization(organization_code,organization_name,organization_type)"
                + " VALUES (?, '历史采购档', 'CUSTOMER') RETURNING id", UUID.class, code);
        db.update("INSERT INTO identity_enterprise(organization_id,credit_code,created_by,create_key) "
                + "VALUES (?,?,?,gen_random_uuid())", org, credit, user);
        db.update("INSERT INTO identity_enterprise_member(organization_id,user_id,member_role,joined_at) "
                + "VALUES (?,?,'ADMIN',now())", org,user);
        return org;
    }

    @Test void unknownChecksumCannotSelectTheLegacyHistory() throws Exception {
        installOldRelease(13, true);
        var before = history(13);
        assertThatThrownBy(() -> startup().migrate()).hasMessageContaining("Unrecognized");
        assertThat(history(16)).isEqualTo(before);
    }

    @Test void refusesKnownHistoryIfItsRecordedEffectsAreMissing() throws Exception {
        installOldRelease(14, false);
        db.execute("ALTER TABLE identity_login_session RENAME COLUMN password_setup_until TO unexpected_column");
        var before = history(14);
        assertThatThrownBy(() -> startup().migrate()).hasMessageContaining("password_setup_until");
        assertThat(history(16)).isEqualTo(before);
    }

    @Test void laterSharedMigrationCanEvolveTheSchemaAndRestartOnTheLegacyLineage() throws Exception {
        int latest = installOldRelease(15, false);
        assertThat(startup().migrate().migrationsExecuted).isEqualTo(latest - 15);
        String next = String.format(java.util.Locale.ROOT, "%03d", latest + 1);
        String script = "V" + next + "__test_evolve_session.sql";
        Path extraClasspath = scripts.resolve("shared-release");
        Path identity = Files.createDirectories(extraClasspath.resolve("db/migration/identity"));
        Files.writeString(identity.resolve(script),
                "ALTER TABLE identity_login_session RENAME COLUMN password_setup_until TO setup_until_v19;");
        var thread = Thread.currentThread();
        ClassLoader original = thread.getContextClassLoader();
        try (var future = new URLClassLoader(new URL[] {extraClasspath.toUri().toURL()}, original)) {
            thread.setContextClassLoader(future);
            assertThat(startup().migrate().migrationsExecuted).isOne();
            assertThat(db.queryForObject("SELECT script FROM flyway_history_identity WHERE version=?", String.class, next))
                    .isEqualTo(script);
            var before = history(latest + 1);
            assertThat(startup().migrate().migrationsExecuted).isZero();
            assertThat(history(latest + 1)).isEqualTo(before);
        } finally {
            thread.setContextClassLoader(original);
        }
    }
}
