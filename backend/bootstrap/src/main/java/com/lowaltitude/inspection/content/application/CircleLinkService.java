package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.CircleLinkController.*;
import static com.lowaltitude.inspection.content.application.CircleLinkController.Error.*;
import static com.lowaltitude.inspection.content.application.CircleLinkSession.CUSTOMER_ACTIVE;
import static com.lowaltitude.inspection.content.application.CircleLinkSession.PILOT_ACTIVE;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Optional;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 关联只允许在验证过的工作会话中选用个人圈内档案，不合并账号、资料或登录权限。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class CircleLinkService {
    private static final String BOTH_ACTIVE = PILOT_ACTIVE + " AND " + CUSTOMER_ACTIVE;
    private static final String CURRENT = "l.issuer_id=? AND l.expires_at>clock_timestamp()";
    private static final Result OK = new Result(true, null, null, null);

    private final JdbcTemplate db;
    private final boolean enabled;
    private final SecureRandom random = new SecureRandom();
    // 单实例部署。重启时使全部未确认的申请失效，已授权关系仍按原始双会话校验。
    private final UUID issuer = UUID.randomUUID();
    private final SecretKeySpec key = new SecretKeySpec(random.generateSeed(32), "HmacSHA256");

    CircleLinkService(JdbcTemplate db, @Value("${circle.link-enabled:false}") boolean enabled) {
        this.db = db;
        this.enabled = enabled;
    }

    public CircleIdentity.Actor resolve(Authentication auth, CircleIdentity.Actor work, UUID grantId) {
        var session = CircleLinkSession.from(auth, work);
        if (!enabled || !session.pilot() || grantId == null) throw GRANT_INVALID.failure();
        return db.query("""
                SELECT l.customer_id FROM circle_link l
                WHERE l.grant_id=? AND l.pilot_id=? AND l.pilot_sid=? AND l.pilot_version=?
                  AND l.pilot_organization_id=? AND
                """ + BOTH_ACTIVE, (row, i) -> new CircleIdentity.Actor(row.getObject(1, UUID.class), false, false),
                grantId, session.account(), session.sid(), session.version(), session.organization())
                .stream().findFirst().orElseThrow(GRANT_INVALID::failure);
    }

    @Transactional(readOnly = true)
    public State state(Authentication auth, CircleIdentity.Actor actor) {
        var s = CircleLinkSession.from(auth, actor);
        String name = name(s.account(), s.pilot());
        String side = s.side();
        Pending pending = enabled ? db.query("""
                SELECT l.id,l.expires_at,l.customer_id FROM circle_link_request l
                WHERE l.%1$s_id=? AND l.%1$s_sid=? AND l.%1$s_version=? AND %2$s
                  AND %3$s AND (l.customer_id IS NULL OR %4$s)
                """.formatted(side, CURRENT, PILOT_ACTIVE, CUSTOMER_ACTIVE), (rs, i) -> {
            UUID customer = rs.getObject("customer_id", UUID.class);
            return new Pending(rs.getObject("id", UUID.class), rs.getTimestamp("expires_at").toInstant(),
                    customer == null ? null : name(customer, false));
        }, s.account(), s.sid(), s.version(), issuer).stream().findFirst().orElse(null) : null;
        return db.query("""
                SELECT l.id, l.customer_id,
                       CASE WHEN ? AND l.pilot_sid=? AND l.pilot_version=? AND l.pilot_organization_id=?
                            AND %s THEN l.grant_id END AS grant_id
                FROM circle_link l WHERE l.%s_id=?
                """.formatted(BOTH_ACTIVE, side), (rs, i) -> {
            UUID grant = rs.getObject("grant_id", UUID.class);
            return new State(s.pilot(), true, grant != null, name,
                    grant == null ? null : name(rs.getObject("customer_id", UUID.class), false),
                    rs.getObject("id", UUID.class), grant, pending);
        }, enabled && s.pilot(), s.sid(), s.version(), s.organization(), s.account())
                .stream().findFirst().orElseGet(() -> new State(s.pilot(), false, false, name, null, null, null, pending));
    }

    private String name(UUID account, boolean pilot) {
        return db.query("""
                SELECT name FROM circle_profile
                WHERE account_id=? AND identity_kind=? AND public_confirmed AND NOT banned
                """, (rs, i) -> rs.getString(1), account, pilot ? "PILOT" : "CUSTOMER")
                .stream().findFirst().orElse(pilot ? "飞手" : "个人用户");
    }

    @Transactional
    public Optional<Result> execute(Authentication auth, CircleIdentity.Actor actor, Request request) {
        var s = CircleLinkSession.from(auth, actor);
        if (request == null || request.action() == null) throw new IllegalArgumentException();
        Action action = request.action();
        if (action != Action.REJECT && action != Action.UNLINK && !enabled) throw new ContentNotFoundException();
        if ((request.code() != null) != (action == Action.ACCEPT)
                || (request.id() != null) != (action != Action.CODE && action != Action.ACCEPT))
            throw new IllegalArgumentException();
        if (((action == Action.CODE || action == Action.CONFIRM) && !s.pilot())
                || (action == Action.ACCEPT && s.pilot())) throw new ContentException(ContentException.Error.FORBIDDEN);

        // 串行化关联写操作，保证用码、换发、并发解绑和限流计数的顺序；普通圈内请求不持此锁。
        db.execute("SELECT pg_advisory_xact_lock(125857, 35)");
        db.update("DELETE FROM circle_link_request WHERE expires_at<=clock_timestamp()");
        if (action == Action.CODE || action == Action.ACCEPT) rateLimit(s.account(), action);
        return switch (action) {
            case CODE -> Optional.of(issue(s));
            case ACCEPT -> accept(s, request.code()) ? Optional.of(OK) : Optional.empty();
            case CONFIRM -> Optional.of(confirm(s, request.id()));
            case REJECT -> Optional.of(reject(s, request.id()));
            case UNLINK -> Optional.of(unlink(s, request.id()));
        };
    }

    private void rateLimit(UUID account, Action action) {
        db.update("DELETE FROM circle_link_attempt WHERE created_at<=clock_timestamp()-interval '5 minutes'");
        int attempts = db.queryForObject("SELECT count(*) FROM circle_link_attempt WHERE account_id=? AND action=?",
                Integer.class, account, action.name());
        if (attempts >= (action == Action.CODE ? 5 : 8)) throw CircleGate.Error.FREQUENT.failure();
        db.update("INSERT INTO circle_link_attempt(account_id,action) VALUES (?,?)", account, action.name());
    }

    private Result issue(CircleLinkSession s) {
        db.update("DELETE FROM circle_link_request WHERE pilot_id=?", s.account());
        for (int attempt = 0; attempt < 8; attempt++) {
            String code = Integer.toString(random.nextInt(900000) + 100000);
            UUID id = UUID.randomUUID();
            byte[] hash = digest(code);
            if (Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS (SELECT 1 FROM circle_link_request WHERE code_hash=?)",
                    Boolean.class, hash))) continue;
            return db.query("""
                    INSERT INTO circle_link_request(id,issuer_id,pilot_id,pilot_sid,pilot_version,pilot_organization_id,code_hash)
                    SELECT ?,?,l.pilot_id,l.pilot_sid,l.pilot_version,l.pilot_organization_id,?
                    FROM (SELECT ?::uuid pilot_id, ?::uuid pilot_sid, ?::integer pilot_version, ?::uuid pilot_organization_id) l
                    WHERE %s RETURNING expires_at
                    """.formatted(PILOT_ACTIVE), (rs, i) -> new Result(true, id, code, rs.getTimestamp(1).toInstant()),
                    id, issuer, hash, s.account(), s.sid(), s.version(), s.organization())
                    .stream().findFirst().orElseThrow(CircleGate.Error.BANNED::failure);
        }
        throw CircleGate.Error.FREQUENT.failure();
    }

    private byte[] digest(String code) {
        try {
            Mac mac = Mac.getInstance(key.getAlgorithm());
            mac.init(key);
            return mac.doFinal(code.getBytes(StandardCharsets.US_ASCII));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException(failure);
        }
    }

    private boolean accept(CircleLinkSession s, String code) {
        if (!code.matches("[1-9][0-9]{5}")) return false;
        var found = db.query("""
                SELECT l.id FROM circle_link_request l WHERE l.code_hash=? AND l.pilot_id<>? AND %s AND %s
                  AND EXISTS (SELECT 1 FROM (SELECT ?::uuid customer_id, ?::uuid customer_sid, ?::integer customer_version) l
                              WHERE %s)
                  AND NOT EXISTS (SELECT 1 FROM circle_link a
                                  WHERE (a.pilot_id=l.pilot_id AND a.customer_id<>?)
                                     OR (a.customer_id=? AND a.pilot_id<>l.pilot_id))
                """.formatted(CURRENT, PILOT_ACTIVE, CUSTOMER_ACTIVE), (rs, i) -> rs.getObject(1, UUID.class),
                digest(code), s.account(), issuer, s.account(), s.sid(), s.version(), s.account(), s.account());
        if (found.isEmpty()) return false;
        // 换一个待确认对象时撤销此前申请，同一个码只允许被一个会话领取一次。
        db.update("DELETE FROM circle_link_request WHERE customer_id=?", s.account());
        return db.update("""
                UPDATE circle_link_request SET customer_id=?,customer_sid=?,customer_version=?,code_hash=NULL
                WHERE id=? AND expires_at>clock_timestamp() AND customer_id IS NULL
                """, s.account(), s.sid(), s.version(), found.get(0)) == 1;
    }

    private Result confirm(CircleLinkSession s, UUID requestId) {
        UUID link = db.query("""
                INSERT INTO circle_link(id,pilot_id,customer_id,grant_id,pilot_sid,pilot_version,
                                        pilot_organization_id,customer_sid,customer_version)
                SELECT ?,l.pilot_id,l.customer_id,?,l.pilot_sid,l.pilot_version,
                       l.pilot_organization_id,l.customer_sid,l.customer_version
                FROM circle_link_request l WHERE l.id=? AND l.pilot_id=? AND l.pilot_sid=?
                  AND l.pilot_version=? AND l.pilot_organization_id=? AND l.customer_id IS NOT NULL
                  AND %s AND %s
                  AND NOT EXISTS (SELECT 1 FROM circle_link other
                                  WHERE other.customer_id=l.customer_id AND other.pilot_id<>l.pilot_id)
                ON CONFLICT(pilot_id) DO UPDATE SET grant_id=EXCLUDED.grant_id,pilot_sid=EXCLUDED.pilot_sid,
                    pilot_version=EXCLUDED.pilot_version,pilot_organization_id=EXCLUDED.pilot_organization_id,
                    customer_sid=EXCLUDED.customer_sid,customer_version=EXCLUDED.customer_version,authorized_at=clock_timestamp()
                WHERE circle_link.customer_id=EXCLUDED.customer_id RETURNING id
                """.formatted(CURRENT, BOTH_ACTIVE), (rs, i) -> rs.getObject(1, UUID.class),
                UUID.randomUUID(), UUID.randomUUID(), requestId, s.account(), s.sid(), s.version(), s.organization(), issuer)
                .stream().findFirst().orElseThrow(CircleGate.Error.CHANGED::failure);
        db.update("DELETE FROM circle_link_request WHERE id=?", requestId);
        recordEvent(s, link, Action.CONFIRM);
        return OK;
    }

    private Result reject(CircleLinkSession s, UUID requestId) {
        int n = db.update("""
                DELETE FROM circle_link_request WHERE id=? AND %1$s_id=? AND %1$s_sid=? AND %1$s_version=?
                """.formatted(s.side()), requestId, s.account(), s.sid(), s.version());
        if (n != 1) throw CircleGate.Error.CHANGED.failure();
        return OK;
    }

    private Result unlink(CircleLinkSession s, UUID linkId) {
        int n = db.update("""
                WITH removed AS (DELETE FROM circle_link WHERE id=? AND %s_id=? RETURNING pilot_id,customer_id),
                cancelled AS (DELETE FROM circle_link_request r USING removed a
                              WHERE r.pilot_id=a.pilot_id OR r.customer_id=a.customer_id)
                INSERT INTO circle_link_event(id,link_id,actor_id,action)
                SELECT ?,?,?,'UNLINK' FROM removed
                """.formatted(s.side()), linkId, s.account(), UUID.randomUUID(), linkId, s.account());
        if (n != 1) throw CircleGate.Error.CHANGED.failure();
        return OK;
    }

    private void recordEvent(CircleLinkSession s, UUID link, Action action) {
        db.update("INSERT INTO circle_link_event(id,link_id,actor_id,action) VALUES (?,?,?,?)",
                UUID.randomUUID(), link, s.account(), action.name());
    }
}
