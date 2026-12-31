package com.lowaltitude.inspection.application.serviceflow;

import com.lowaltitude.inspection.application.reservation.AesGcmSensitiveDataCipher;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

@Service
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class PilotAccounts {
    private static final String PROFILE =
            """
            SELECT p.user_id,u.display_name,u.login_name,u.status,p.version,o.organization_name,
                   p.license_type,p.license_number_ciphertext,p.license_valid_until,
                   coalesce(p.license_valid_until >= (now() AT TIME ZONE 'Asia/Shanghai')::date,false) certified
            FROM identity_provider_pilot p JOIN identity_user u ON u.id=p.user_id
            JOIN identity_organization o ON o.id=p.organization_id WHERE p.organization_id=? AND p.removed_at IS NULL
            """;
    private final JdbcTemplate db;
    private final PilotCommands commands;
    private final PasswordEncoder passwords;
    private final AesGcmSensitiveDataCipher cipher;
    private final org.springframework.beans.factory.ObjectProvider<com.lowaltitude.inspection.identity.application.presence.PresenceService> presence;
    private final SecureRandom random = new SecureRandom();

    PilotAccounts(
            JdbcTemplate db,
            PilotCommands commands,
            PasswordEncoder passwords,
            String key) {
        this(db, commands, passwords, key, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    PilotAccounts(
            JdbcTemplate db,
            PilotCommands commands,
            PasswordEncoder passwords,
            @Value("${INSPECTION_DATA_ENCRYPTION_BASE64_KEY}") String key,
            org.springframework.beans.factory.ObjectProvider<com.lowaltitude.inspection.identity.application.presence.PresenceService> presence) {
        this.db = db;
        this.commands = commands;
        this.passwords = passwords;
        this.cipher = new AesGcmSensitiveDataCipher(key);
        this.presence = presence;
    }

    record Profile(
            UUID id,
            String displayName,
            String mobile,
            String status,
            int version,
            String organizationName,
            String licenseType,
            String licenseNumber,
            LocalDate licenseValidUntil,
            boolean certified) {}

    record Input(
            String displayName,
            String mobile,
            String licenseType,
            String licenseNumber,
            LocalDate licenseValidUntil) {}

    record Created(Profile pilot, String initialPassword) {}

    List<Profile> list(CurrentSubject actor) {
        commands.manage(actor);
        return db.query(
                PROFILE + " ORDER BY u.display_name,p.user_id",
                this::profile,
                actor.organizationId());
    }

    @Transactional
    public Profile me(CurrentSubject actor) {
        lockActive(actor);
        return find(actor.organizationId(), actor.subjectId());
    }

    // A share lock spans each pilot operation so a simultaneous deactivation cannot strand a task.
    void lockActive(CurrentSubject actor) {
        PilotCommands.work(actor);
        int currentVersion = active(actor.organizationId(), actor.subjectId());
        if (actor.tokenVersion() != currentVersion) throw new PlanForbiddenException();
    }

    int active(UUID org, UUID user) {
        lockProfile(org, user, false);
        // Read account and membership after waiting for the profile lock, in a fresh statement snapshot.
        return db.query("""
                SELECT u.token_version FROM identity_user u
                JOIN identity_organization o ON o.id=u.default_organization_id
                JOIN identity_organization_member m ON m.user_id=u.id AND m.organization_id=o.id
                WHERE o.id=? AND u.id=? AND u.status='ACTIVE' AND o.organization_type='PROVIDER'
                  AND o.status='ACTIVE' AND m.member_status='ACTIVE'
                """, (rs,n) -> rs.getInt(1), org, user).stream().findFirst()
                .orElseThrow(PlanResourceNotFoundException::new);
    }

    private void lockProfile(UUID org, UUID id, boolean exclusive) {
        String mode = exclusive ? " FOR UPDATE" : " FOR SHARE";
        if (db.queryForList("SELECT user_id FROM identity_provider_pilot WHERE organization_id=? AND user_id=? AND removed_at IS NULL" + mode,
                UUID.class, org, id).isEmpty()) throw new PlanResourceNotFoundException();
    }

    @Transactional
    public Created create(CurrentSubject actor, UUID key, Input input, String requestId) {
        commands.manage(actor);
        validate(input, true);
        UUID id = UUID.randomUUID();
        UUID prior = commands.prior(actor, key, id, "CREATE", input);
        if (prior != null) return new Created(find(actor.organizationId(), prior), null);
        String password = initialPassword();
        // The number is a work login. Keep it separate from personal SMS account bindings.
        int created =
                db.update(
                        """
                INSERT INTO identity_user(id,login_name,display_name,password_hash,default_organization_id)
                SELECT ?,?,?,?,id FROM identity_organization WHERE id=? AND status='ACTIVE' AND organization_type='PROVIDER'
                ON CONFLICT(login_name) DO NOTHING
                """,
                        id,
                        input.mobile(),
                        input.displayName().trim(),
                        passwords.encode(password),
                        actor.organizationId());
        if (created != 1) throw PilotProblem.conflict("该手机号已用于工作账号，或机构当前不可用");
        db.update(
                "INSERT INTO identity_organization_member(organization_id,user_id) VALUES(?,?)",
                actor.organizationId(),
                id);
        db.update(
                """
                INSERT INTO identity_user_role(user_id,organization_id,role_id)
                SELECT ?,?,id FROM identity_role WHERE role_code='PROVIDER_PILOT'
                """,
                id,
                actor.organizationId());
        db.update(
                """
                INSERT INTO identity_provider_pilot(user_id,organization_id,license_type,license_number_ciphertext,license_valid_until)
                VALUES(?,?,?,?,?)
                """,
                id,
                actor.organizationId(),
                trim(input.licenseType()),
                encrypt(input.licenseNumber()),
                input.licenseValidUntil());
        audit(actor, id, "CREATE", requestId);
        return new Created(find(actor.organizationId(), id), password);
    }

    @Transactional
    public Profile edit(
            CurrentSubject actor, UUID id, UUID key, int version, Input input, String requestId) {
        commands.manage(actor);
        validate(input, false);
        Profile current = lock(actor, id);
        if (commands.prior(actor, key, id, "EDIT", id, version, input) != null) return current;
        if (current.version() != version) throw new PlanVersionConflictException();
        if (input.mobile() != null && !input.mobile().equals(current.mobile()))
            throw new PlanValidationException();
        db.update(
                "UPDATE identity_user SET display_name=?,version=version+1,updated_at=now() WHERE id=?",
                input.displayName().trim(),
                id);
        db.update(
                """
                UPDATE identity_provider_pilot SET license_type=?,license_number_ciphertext=?,license_valid_until=?,version=version+1
                WHERE user_id=?
                """,
                trim(input.licenseType()),
                encrypt(input.licenseNumber()),
                input.licenseValidUntil(),
                id);
        audit(actor, id, "EDIT", requestId);
        return find(actor.organizationId(), id);
    }

    @Transactional
    public Profile changeStatus(
            CurrentSubject actor, UUID id, UUID key, int version, String status, String requestId) {
        commands.manage(actor);
        if (!"ACTIVE".equals(status) && !"DISABLED".equals(status))
            throw new PlanValidationException();
        Profile current = lock(actor, id);
        if (commands.prior(actor, key, id, "STATUS", id, version, status) != null) return current;
        if (current.version() != version) throw new PlanVersionConflictException();
        if (status.equals(current.status())) return current;
        db.update(
                "UPDATE identity_user SET status=?,version=version+1,token_version=token_version+1,updated_at=now() WHERE id=?",
                status,
                id);
        db.update("UPDATE identity_provider_pilot SET version=version+1 WHERE user_id=?", id);
        db.update(
                "UPDATE identity_organization_member SET member_status=?,updated_at=now() WHERE organization_id=? AND user_id=?",
                status,
                actor.organizationId(),
                id);
        if ("DISABLED".equals(status)) {
            revoke(id);
            // 定向任务保留原人，待服务商发起协调。只有普通任务可以回到大厅。
            boolean protectCrew = tableExists("demand_crew");
            if (tableExists("service_order_flight_task")) {
                db.update("""
                        WITH released AS (
                            UPDATE service_order_flight_task SET pilot_id=NULL,status='AVAILABLE',version=version+1
                            WHERE pilot_id=? AND status='ASSIGNED' %s RETURNING id
                        )
                        INSERT INTO service_order_flight_event(task_id,actor_id,pilot_id,event_code,message)
                        SELECT id,?,?,'RECALLED','飞手账号停用，未开工作业已回到任务大厅' FROM released
                        """.formatted(protectCrew ? "AND NOT EXISTS (SELECT 1 FROM demand_crew c WHERE c.task_id=service_order_flight_task.id)" : ""), id, actor.subjectId(), id);
            }
            if (tableExists("inspection_service_visit")) {
                db.update(
                        """
                        WITH released AS (
                          UPDATE inspection_service_visit SET pilot_id=NULL,pilot_source=NULL,pilot_assigned_at=NULL,
                            pilot_schedule_changed=false,version=version+1,updated_by=?,updated_at=now()
                          WHERE pilot_id=? AND status IN ('PENDING_SCHEDULE','SCHEDULED') %s RETURNING id
                        ) INSERT INTO inspection_pilot_history(visit_id,pilot_id,actor_id,action,request_id)
                          SELECT id,?,?,'DISABLE',? FROM released
                        """.formatted(protectCrew ? "AND NOT EXISTS (SELECT 1 FROM demand_crew c WHERE c.task_id=inspection_service_visit.id)" : ""),
                        actor.subjectId(),
                        id,
                        id,
                        actor.subjectId(),
                        requestId);
            }
        }
        audit(actor, id, status, requestId);
        return find(actor.organizationId(), id);
    }

    @Transactional
    public void delete(
            CurrentSubject actor, UUID id, UUID key, int version, String requestId) {
        commands.manage(actor);
        if (commands.existing(actor, key, "DELETE", id, version) != null) return;
        Profile current = lock(actor, id);
        if (commands.prior(actor, key, id, "DELETE", id, version) != null) return;
        if (current.version() != version) throw new PlanVersionConflictException();
        if (!"DISABLED".equals(current.status())) {
            throw PilotProblem.conflict("请先停用飞手账号，再执行删除");
        }
        if (hasActiveTasks(id)) {
            throw PilotProblem.conflict("该飞手仍有进行中的巡检或飞行作业，暂不能删除");
        }
        revoke(id);
        db.update("UPDATE identity_provider_pilot SET removed_at=now(),version=version+1 WHERE user_id=?", id);
        db.update(
                "UPDATE identity_organization_member SET member_status='DISABLED',updated_at=now() WHERE organization_id=? AND user_id=?",
                actor.organizationId(),
                id);
        db.update(
                "UPDATE identity_user SET login_name='removed:' || id,status='DISABLED',token_version=token_version+1,version=version+1,updated_at=now() WHERE id=?",
                id);
        audit(actor, id, "DELETE", requestId);
    }

    private boolean hasActiveTasks(UUID pilotId) {
        if (tableExists("service_order_flight_task")
                && Boolean.TRUE.equals(
                        db.queryForObject(
                                "SELECT EXISTS (SELECT 1 FROM service_order_flight_task WHERE pilot_id=? AND status IN ('ASSIGNED','IN_PROGRESS'))",
                                Boolean.class,
                                pilotId))) {
            return true;
        }
        return tableExists("inspection_service_visit")
                && Boolean.TRUE.equals(
                        db.queryForObject(
                                """
                                SELECT EXISTS (
                                    SELECT 1 FROM inspection_service_visit v
                                    JOIN inspection_service_order o ON o.id = v.service_order_id
                                    WHERE v.pilot_id = ?
                                      AND v.status IN ('PENDING_SCHEDULE', 'SCHEDULED', 'IN_PROGRESS')
                                      AND o.status NOT IN ('COMPLETED', 'CLOSED', 'CANCELLED')
                                )
                                """,
                                Boolean.class,
                                pilotId));
    }

    private boolean tableExists(String tableName) {
        return Boolean.TRUE.equals(
                db.queryForObject("SELECT to_regclass(?) IS NOT NULL", Boolean.class, tableName));
    }

    @Transactional
    public void password(
            CurrentSubject actor, String oldPassword, String newPassword, String requestId) {
        PilotCommands.work(actor);
        lock(actor, actor.subjectId());
        active(actor.organizationId(), actor.subjectId());
        if (oldPassword == null || oldPassword.isEmpty() || oldPassword.length() > 100)
            throw PilotProblem.invalid("请填写有效的当前密码");
        if (newPassword == null
                || !newPassword.matches("^(?=.*[A-Za-z])(?=.*[0-9])[^\\p{Z}\\s\\p{Cc}\\p{Cs}]{8,64}$"))
            throw PilotProblem.invalid("新密码需为 8–64 位，包含字母和数字，不含空白或控制字符");
        if (newPassword.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)
            throw PilotProblem.invalid("新密码不能超过 72 字节，请减少中文或表情字符");
        if (newPassword.equals(oldPassword)) throw PilotProblem.invalid("新密码应与原密码不同");
        String hash =
                db.queryForObject(
                        "SELECT password_hash FROM identity_user WHERE id=? FOR UPDATE",
                        String.class,
                        actor.subjectId());
        if (!passwords.matches(oldPassword, hash)) throw PilotProblem.conflict("当前密码不正确");
        db.update(
                "UPDATE identity_user SET password_hash=?,token_version=token_version+1,version=version+1,updated_at=now() WHERE id=?",
                passwords.encode(newPassword),
                actor.subjectId());
        revoke(actor.subjectId());
        audit(actor, actor.subjectId(), "PASSWORD", requestId);
    }

    private void revoke(UUID id) {
        db.update(
                """
                UPDATE identity_refresh_token SET status='REVOKED',revoked_at=now(),revoke_reason='ACCOUNT_CHANGED',
                    updated_at=now(),version=version+1 WHERE user_id=? AND status='ACTIVE'
                """,
                id);
        db.update(
                "UPDATE identity_login_session SET revoked_at=now(),revoke_reason='SIGNED_OUT' WHERE user_id=? AND revoked_at IS NULL",
                id);
        var tracker = presence == null ? null : presence.getIfAvailable();
        if (tracker != null) {
            tracker.closeSessionsOnRevoke(id, null);
        }
    }

    @Transactional
    public Created reset(CurrentSubject actor, UUID id, UUID key, int version, String requestId) {
        commands.manage(actor);
        Profile current = lock(actor, id);
        if (commands.prior(actor, key, id, "RESET_PASSWORD", id, version) != null) {
            return new Created(current, null);
        }
        if (current.version() != version) throw new PlanVersionConflictException();
        if (!current.status().equals("ACTIVE")) throw PilotProblem.conflict("请先启用飞手账号，再重置密码");
        String password = initialPassword();
        db.update(
                """
                UPDATE identity_user SET password_hash=?,token_version=token_version+1,version=version+1,updated_at=now()
                WHERE id=?
                """,
                passwords.encode(password),
                id);
        db.update("UPDATE identity_provider_pilot SET version=version+1 WHERE user_id=?", id);
        revoke(id);
        audit(actor, id, "PASSWORD_RESET", requestId);
        return new Created(find(actor.organizationId(), id), password);
    }

    private String initialPassword() {
        byte[] secret = new byte[18];
        random.nextBytes(secret);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(secret) + "a7";
    }

    private Profile lock(CurrentSubject actor, UUID id) {
        lockProfile(actor.organizationId(), id, true);
        return find(actor.organizationId(), id);
    }

    private Profile find(UUID org, UUID id) {
        return db.query(PROFILE + " AND p.user_id=?", this::profile, org, id).stream()
                .findFirst()
                .orElseThrow(PlanResourceNotFoundException::new);
    }

    private Profile profile(ResultSet r, int index) throws SQLException {
        String number = r.getString("license_number_ciphertext");
        return new Profile(
                r.getObject("user_id", UUID.class),
                r.getString("display_name"),
                r.getString("login_name"),
                r.getString("status"),
                r.getInt("version"),
                r.getString("organization_name"),
                r.getString("license_type"),
                number == null ? null : cipher.decrypt(number),
                r.getObject("license_valid_until", LocalDate.class),
                r.getBoolean("certified"));
    }

    private void audit(CurrentSubject actor, UUID id, String op, String requestId) {
        db.update(
                """
                INSERT INTO identity_auth_audit(actor_user_id,action_code,target_type,target_id,organization_id,request_id,result_code)
                VALUES(?,?,'PROVIDER_PILOT',?,?,?,'SUCCESS')
                """,
                actor.subjectId(),
                "PILOT_" + op,
                id,
                actor.organizationId(),
                requestId);
    }

    private void validate(Input input, boolean creation) {
        if (input == null
                || trim(input.displayName()) == null
                || input.displayName().length() > 80
                || creation
                        && (input.mobile() == null || !input.mobile().matches("1[3-9][0-9]{9}")))
            throw new PlanValidationException();
        String type = trim(input.licenseType()), number = trim(input.licenseNumber());
        if ((type == null) != (number == null)
                || (type == null) != (input.licenseValidUntil() == null)
                || type != null && (type.length() > 80 || number.length() > 120))
            throw new PlanValidationException();
    }

    private static String trim(String text) {
        return text == null || text.isBlank() ? null : text.trim();
    }

    private String encrypt(String text) {
        return trim(text) == null ? null : cipher.encrypt(trim(text));
    }
}
