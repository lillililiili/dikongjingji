package com.lowaltitude.inspection.application.serviceflow;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.ModuleFlywayFactory;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.transaction.support.TransactionTemplate;

import java.security.SecureRandom;
import java.time.LocalDate;
import java.util.Base64;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

/** Runs only when explicitly pointed at an e2e database, and owns its disposable schema. */
class PilotAccountsPostgresIT {
    private final String schema = "pilotaccounts_" + UUID.randomUUID().toString().replace("-", "");
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder(4);
    private final UUID org = UUID.randomUUID(), otherOrg = UUID.randomUUID();
    private JdbcTemplate admin;
    private JdbcTemplate db;
    private TransactionTemplate tx;
    private PilotAccounts accounts;
    private CurrentSubject provider, otherProvider;

    @BeforeEach
    void setup() {
        String database = System.getenv("E2E_PG_DATABASE");
        assertThat(database).matches("inspection_e2e(?:_[a-z0-9_]+)?");
        String url = "jdbc:postgresql://127.0.0.1:15438/" + database;
        String pass = System.getenv("E2E_DATABASE_PASSWORD");
        admin = new JdbcTemplate(new DriverManagerDataSource(url, "inspection_e2e", pass));
        admin.execute("CREATE SCHEMA " + schema);
        var source =
                new DriverManagerDataSource(
                        url + "?currentSchema=" + schema, "inspection_e2e", pass);
        new ModuleFlywayFactory().identity(source).migrate();
        db = new JdbcTemplate(source);
        tx = new TransactionTemplate(new DataSourceTransactionManager(source));
        byte[] encryptionKey = new byte[32];
        new SecureRandom().nextBytes(encryptionKey);
        accounts =
                new PilotAccounts(
                        db,
                        new PilotCommands(db, new ObjectMapper().findAndRegisterModules()),
                        passwords,
                        Base64.getEncoder().encodeToString(encryptionKey));
        provider = operator(org);
        otherProvider = operator(otherOrg);
    }

    @AfterEach
    void cleanup() {
        if (admin != null) admin.execute("DROP SCHEMA " + schema + " CASCADE");
    }

    @Test
    void workLoginAndOneTimeSecretsStaySeparateFromPersonalMobileCredentials() {
        String number = "13900000009";
        UUID personal = UUID.randomUUID();
        db.update(
                """
                INSERT INTO identity_user(id,login_name,mobile,registered_via,display_name,password_hash)
                VALUES(?,'personal',?,'PHONE','个人用户','!')
                """,
                personal,
                number);
        var input =
                new PilotAccounts.Input(
                        "测试飞手", number, "执照", "TEST-REGISTRATION", LocalDate.of(2099, 1, 1));
        UUID createKey = UUID.randomUUID();
        var created = inTx(() -> accounts.create(provider, createKey, input, "test-create"));
        UUID id = created.pilot().id();
        assertThat(created.pilot().certified()).isTrue();
        assertThat(created.initialPassword()).isNotBlank();
        assertThat(
                        inTx(() -> accounts.create(provider, createKey, input, "test-replay"))
                                .initialPassword())
                .isNull();
        assertThat(
                        db.queryForObject(
                                "SELECT id FROM identity_user WHERE mobile=?", UUID.class, number))
                .isEqualTo(personal);
        assertThat(
                        db.queryForObject(
                                "SELECT id FROM identity_user WHERE login_name=? AND registered_via='PASSWORD'",
                                UUID.class,
                                number))
                .isEqualTo(id);
        assertThat(
                        db.queryForObject(
                                "SELECT license_number_ciphertext FROM identity_provider_pilot WHERE user_id=?",
                                String.class,
                                id))
                .doesNotContain(input.licenseNumber());
        assertThat(
                        db.queryForList(
                                """
                SELECT r.role_code FROM identity_user_role ur JOIN identity_role r ON r.id=ur.role_id
                WHERE ur.user_id=? AND ur.organization_id=?
                """,
                                String.class,
                                id,
                                org))
                .containsExactly("PROVIDER_PILOT");
        assertThat(accounts.list(otherProvider)).isEmpty();
        assertThatThrownBy(
                        () ->
                                inTx(
                                        () ->
                                                accounts.reset(
                                                        otherProvider,
                                                        id,
                                                        UUID.randomUUID(),
                                                        0,
                                                        "other")))
                .isInstanceOf(PlanResourceNotFoundException.class);

        UUID resetKey = UUID.randomUUID();
        var reset = inTx(() -> accounts.reset(provider, id, resetKey, 0, "reset"));
        assertThat(reset.initialPassword()).isNotBlank().isNotEqualTo(created.initialPassword());
        assertThat(
                        inTx(() -> accounts.reset(provider, id, resetKey, 0, "reset-replay"))
                                .initialPassword())
                .isNull();
        String hash =
                db.queryForObject(
                        "SELECT password_hash FROM identity_user WHERE id=?", String.class, id);
        assertThat(passwords.matches(reset.initialPassword(), hash)).isTrue();
        assertThat(passwords.matches(created.initialPassword(), hash)).isFalse();
        assertThat(
                        db.queryForObject(
                                "SELECT token_version FROM identity_user WHERE id=?",
                                Integer.class,
                                id))
                .isOne();
        assertThat(
                        db.queryForList(
                                "SELECT action_code FROM identity_auth_audit WHERE target_id=? ORDER BY occurred_at",
                                String.class,
                                id))
                .containsExactly("PILOT_CREATE", "PILOT_PASSWORD_RESET");

        // Active pilots cannot be removed until disabled; after removal, roster is empty and number is reusable.
        assertThatThrownBy(() -> inTx(() -> {
            accounts.delete(provider, id, UUID.randomUUID(), reset.pilot().version(), "del-active");
            return null;
        })).isInstanceOf(PilotProblem.class);
        var disabled = inTx(() -> accounts.changeStatus(provider, id, UUID.randomUUID(), reset.pilot().version(), "DISABLED", "disable"));
        UUID deleteKey = UUID.randomUUID();
        inTx(() -> {
            accounts.delete(provider, id, deleteKey, disabled.version(), "delete");
            return null;
        });
        // Idempotent replay returns cleanly without 404.
        inTx(() -> {
            accounts.delete(provider, id, deleteKey, disabled.version(), "delete-replay");
            return null;
        });
        assertThat(accounts.list(provider)).isEmpty();
        var recreated = inTx(() -> accounts.create(provider, UUID.randomUUID(), input, "recreate"));
        assertThat(recreated.pilot().id()).isNotEqualTo(id);
    }

    @Test
    void pilotRoleCannotManageOtherPilotsAndWrongOrganizationMemberCannotManageRoster() {
        var fakePilot =
                new CurrentSubject(
                        provider.subjectId(),
                        Set.of("PROVIDER_PILOT"),
                        org,
                        Set.of("inspection.pilot.work"),
                        0);
        assertThatThrownBy(() -> accounts.list(fakePilot))
                .isInstanceOf(PlanForbiddenException.class);
        var wrongMembership =
                new CurrentSubject(
                        provider.subjectId(),
                        provider.roles(),
                        otherOrg,
                        provider.permissions(),
                        0);
        assertThatThrownBy(() -> accounts.list(wrongMembership))
                .isInstanceOf(PlanForbiddenException.class);
        assertThatThrownBy(() -> inTx(() -> accounts.me(provider)))
                .isInstanceOf(PlanForbiddenException.class);
    }

    private CurrentSubject operator(UUID organization) {
        UUID user = UUID.randomUUID();
        db.update(
                "INSERT INTO identity_organization(id,organization_code,organization_name,organization_type) VALUES(?,?,?,'PROVIDER')",
                organization,
                organization.toString(),
                "测试服务商");
        db.update(
                "INSERT INTO identity_user(id,login_name,display_name,password_hash,default_organization_id) VALUES(?,?,?,'!',?)",
                user,
                user.toString(),
                "工作台",
                organization);
        db.update(
                "INSERT INTO identity_organization_member(organization_id,user_id) VALUES(?,?)",
                organization,
                user);
        return new CurrentSubject(
                user,
                Set.of("PROVIDER_OPERATOR"),
                organization,
                Set.of("inspection.pilot.manage"),
                0);
    }

    private <T> T inTx(Supplier<T> call) {
        return tx.execute(status -> call.get());
    }
}
