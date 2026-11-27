package com.lowaltitude.inspection.application.serviceflow;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.UUID;

@Component
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class PilotCommands {
    private final JdbcTemplate db;
    private final ObjectMapper json;

    PilotCommands(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    /** Uniqueness serializes retries. Failed commands roll back their receipt with their writes. */
    UUID prior(CurrentSubject actor, UUID key, UUID resource, String action, Object... values) {
        String hash;
        try {
            byte[] input =
                    json.writeValueAsBytes(new Object[] {actor.organizationId(), action, values});
            hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(input));
        } catch (JsonProcessingException | NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
        if (db.update(
                        """
                INSERT INTO identity_pilot_command(actor_id,command_key,command_hash,resource_id)
                VALUES(?,?,?,?) ON CONFLICT DO NOTHING
                """,
                        actor.subjectId(),
                        key,
                        hash,
                        resource)
                == 1) return null;
        return db.query(
                        """
                SELECT command_hash,resource_id FROM identity_pilot_command WHERE actor_id=? AND command_key=?
                """,
                        (rs, n) -> {
                            if (!hash.equals(rs.getString(1)))
                                throw new PlanIdempotencyConflictException();
                            return rs.getObject(2, UUID.class);
                        },
                        actor.subjectId(),
                        key)
                .getFirst();
    }

    static void authorize(CurrentSubject actor, String role, String permission) {
        if (actor == null
                || actor.organizationId() == null
                || !actor.roles().contains(role)
                || !actor.permissions().contains(permission)) throw new PlanForbiddenException();
    }

    void manage(CurrentSubject actor) {
        authorize(actor, "PROVIDER_OPERATOR", "inspection.pilot.manage");
        boolean activeProvider =
                Boolean.TRUE.equals(
                        db.queryForObject(
                                """
                SELECT EXISTS (SELECT 1 FROM identity_organization o JOIN identity_organization_member m
                    ON m.organization_id=o.id AND m.member_status='ACTIVE'
                    WHERE o.id=? AND o.organization_type='PROVIDER' AND o.status='ACTIVE' AND m.user_id=?)
                """,
                                Boolean.class,
                                actor.organizationId(),
                                actor.subjectId()));
        if (!activeProvider) throw new PlanForbiddenException();
    }

    static void work(CurrentSubject actor) {
        authorize(actor, "PROVIDER_PILOT", "inspection.pilot.work");
    }
}
