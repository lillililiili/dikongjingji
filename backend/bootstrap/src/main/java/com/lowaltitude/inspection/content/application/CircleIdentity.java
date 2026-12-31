package com.lowaltitude.inspection.content.application;

import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;

/** 请求头只能选择已授权身份。账号、机构、岗位和执照均从当前授权及有效档案核对。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public final class CircleIdentity {
    public record Actor(UUID accountId, boolean pilot, boolean certified) {}

    private final JdbcTemplate db;

    public CircleIdentity(JdbcTemplate db) {
        this.db = db;
    }

    public Actor require(Authentication auth, String identity) {
        Actor actor = viewer(auth, identity);
        if (actor == null) throw new ContentException(ContentException.Error.UNAUTHORIZED);
        return actor;
    }

    public Actor viewer(Authentication auth, String identity) {
        String kind = identity == null ? "CUSTOMER" : identity;
        boolean pilot = "PILOT".equals(kind);
        if (!pilot && !"CUSTOMER".equals(kind)) throw new IllegalArgumentException("invalid circle identity");
        if (auth == null || auth instanceof AnonymousAuthenticationToken) return null;
        if (!auth.isAuthenticated()) throw forbidden();
        CurrentSubject current = subject(auth.getPrincipal());
        if (!current.roles().contains(pilot ? "PROVIDER_PILOT" : "CUSTOMER")
                || (pilot && (current.organizationId() == null || !current.permissions().contains("inspection.pilot.work")))) {
            throw forbidden();
        }
        // JWT 已由统一验证器校验。转码后再次执行本查询，避免使用已撤销的会话或旧岗位。
        UUID session = null;
        if (auth.getPrincipal() instanceof Jwt jwt && jwt.hasClaim("sid")) {
            session = UUID.fromString(jwt.getClaimAsString("sid"));
        }
        String sql = """
                SELECT %s
                  FROM (SELECT ?::uuid account_id, ?::text identity_kind) me
                  JOIN identity_user u ON u.id=me.account_id
                 WHERE u.token_version=? AND %s
                """.formatted(pilot ? certified("me") : "false", visible("me"));
        var args = new java.util.ArrayList<Object>();
        args.add(current.subjectId());
        args.add(kind);
        args.add(current.tokenVersion());
        if (pilot) {
            sql += " AND u.default_organization_id=?";
            args.add(current.organizationId());
        }
        if (session != null) {
            sql += " AND EXISTS (SELECT 1 FROM identity_login_session s WHERE s.id=? AND s.user_id=u.id AND s.revoked_at IS NULL)";
            args.add(session);
        }
        return db.query(sql, (rs, index) -> new Actor(current.subjectId(), pilot, rs.getBoolean(1)), args.toArray())
                .stream().findFirst().orElseThrow(CircleIdentity::forbidden);
    }

    private static CurrentSubject subject(Object principal) {
        if (principal instanceof CurrentSubject current) return current;
        if (principal instanceof Jwt jwt) {
            try {
                Number version = jwt.getClaim("tokenVersion");
                String organization = jwt.getClaimAsString("organizationId");
                return new CurrentSubject(UUID.fromString(jwt.getClaimAsString("subjectId")),
                        Set.copyOf(jwt.getClaimAsStringList("roles")),
                        organization == null || organization.isBlank() ? null : UUID.fromString(organization),
                        Set.copyOf(jwt.getClaimAsStringList("permissions")), version.intValue());
            } catch (RuntimeException invalid) {
                throw forbidden();
            }
        }
        throw forbidden();
    }

    private static ContentException forbidden() {
        return new ContentException(ContentException.Error.FORBIDDEN);
    }

    public static String visible(String alias) {
        return CircleIdentitySql.visible(alias);
    }

    public static String certified(String alias) {
        return CircleIdentitySql.certified(alias);
    }
}
