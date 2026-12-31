package com.lowaltitude.inspection.content.application;

import java.util.UUID;

import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;

/** 关联只认带 sid 的登录会话。角色和动态权限仍由 CircleIdentity 原有逻辑校验。 */
record CircleLinkSession(UUID account, boolean pilot, UUID sid, int version, UUID organization) {
    static CircleLinkSession from(Authentication auth, CircleIdentity.Actor actor) {
        if (actor == null || auth == null || !auth.isAuthenticated() || !(auth.getPrincipal() instanceof Jwt jwt))
            throw CircleLinkController.Error.GRANT_INVALID.failure();
        try {
            UUID id = UUID.fromString(jwt.getClaimAsString("subjectId"));
            Number version = jwt.getClaim("tokenVersion");
            UUID sid = UUID.fromString(jwt.getClaimAsString("sid"));
            UUID org = actor.pilot() ? UUID.fromString(jwt.getClaimAsString("organizationId")) : null;
            if (!actor.accountId().equals(id)
                    || !jwt.getClaimAsStringList("roles").contains(actor.pilot() ? "PROVIDER_PILOT" : "CUSTOMER")
                    || (actor.pilot() && !jwt.getClaimAsStringList("permissions").contains("inspection.pilot.work"))) {
                throw new IllegalArgumentException();
            }
            return new CircleLinkSession(id, actor.pilot(), sid, version.intValue(), org);
        } catch (RuntimeException invalid) {
            throw CircleLinkController.Error.GRANT_INVALID.failure();
        }
    }

    String side() { return pilot ? "pilot" : "customer"; }

    static final String PILOT_ACTIVE = active(true);
    static final String CUSTOMER_ACTIVE = active(false);

    // l 只能是服务端构造的关联申请或授权表。每次使用都核对签发时的双方会话和实际在职权限。
    private static String active(boolean pilot) {
        return """
                EXISTS (SELECT 1 FROM identity_user u
                        JOIN identity_login_session s ON s.user_id=u.id
                        CROSS JOIN LATERAL (SELECT u.id account_id, '%1$s'::text identity_kind) subject
                        WHERE u.id=l.%2$s_id AND s.id=l.%2$s_sid AND s.revoked_at IS NULL
                            AND u.token_version=l.%2$s_version %3$s AND %4$s
                            AND EXISTS (SELECT 1 FROM identity_refresh_token t
                                        WHERE t.family_id=s.id AND t.user_id=u.id AND t.token_version=u.token_version
                                          AND t.status='ACTIVE' AND t.expires_at>statement_timestamp()
                                          AND t.family_expires_at>statement_timestamp())
                            AND NOT EXISTS (SELECT 1 FROM circle_profile p
                                            WHERE p.account_id=u.id AND p.identity_kind='%1$s' AND p.banned))
                """.formatted(pilot ? "PILOT" : "CUSTOMER", pilot ? "pilot" : "customer",
                pilot ? "AND u.default_organization_id=l.pilot_organization_id" : "", CircleIdentitySql.visible("subject"));
    }

    @Override public String toString() { return "CircleLinkSession[" + side() + "]"; }
}
