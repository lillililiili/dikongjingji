package com.lowaltitude.inspection.crew;

import static com.lowaltitude.inspection.crew.CrewModel.*;

import com.lowaltitude.inspection.content.application.CircleIdentity;
import com.lowaltitude.inspection.content.application.ContentNotFoundException;
import com.lowaltitude.inspection.ops.OpsActors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class CrewAccess {
    private final CircleIdentity identities;
    private final OpsActors operators;
    private final JdbcTemplate db;
    private final boolean enabled;

    CrewAccess(CircleIdentity identities, OpsActors operators, JdbcTemplate db, @Value("${crew.enabled:false}") boolean enabled) {
        this.identities = identities;
        this.operators = operators;
        this.db = db;
        this.enabled = enabled;
    }

    Actor actor(Authentication authentication, String kind, String grant) {
        if (!enabled) throw new ContentNotFoundException();
        if (grant != null) throw new AccessDeniedException("circle grants cannot authorize work");
        if ("CUSTOMER".equals(kind) || "PILOT".equals(kind)) {
            var subject = identities.require(authentication, kind);
            return new Actor(subject.accountId(), subject.pilot() ? Role.PILOT : Role.CUSTOMER, null);
        }
        if (!"PROVIDER".equals(kind)) throw new AccessDeniedException("unknown crew identity");
        var user = operators.provider(authentication);
        boolean valid = Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM identity_organization_member m
                    JOIN identity_organization o ON o.id=m.organization_id
                    JOIN identity_business_identity b ON b.organization_id=o.id
                    JOIN identity_user_role ur ON ur.organization_id=o.id AND ur.user_id=m.user_id
                    JOIN identity_role r ON r.id=ur.role_id
                    WHERE m.user_id=? AND m.organization_id=? AND m.member_status='ACTIVE' AND m.removed_at IS NULL
                      AND o.status='ACTIVE' AND b.status='ACTIVE' AND b.kind='SERVICE_PROVIDER'
                      AND r.role_code='PROVIDER_OPERATOR' AND r.status='ACTIVE' AND r.scope_type='ORGANIZATION'
                      AND ur.valid_from<=now() AND (ur.valid_until IS NULL OR ur.valid_until>now()))
                """, Boolean.class, user.accountId(), user.organizationId()));
        if (!valid) throw new AccessDeniedException("inactive provider membership");
        return new Actor(user.accountId(), Role.PROVIDER, user.organizationId());
    }
}
