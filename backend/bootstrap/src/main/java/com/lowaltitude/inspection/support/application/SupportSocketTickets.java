package com.lowaltitude.inspection.support.application;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.AccountStatePort;
import com.lowaltitude.inspection.identity.domain.IdentityAccount;
import com.lowaltitude.inspection.identity.domain.IdentityAccountPort;
import com.lowaltitude.inspection.identity.domain.IdentityAccountStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SupportSocketTickets {
    static final int TTL_SECONDS = 30;
    enum Scope { CUSTOMER, PLATFORM, PROVIDER }
    record Grant(Scope scope, UUID subject, UUID organization, int version, UUID sessionId, Instant expiresAt) {
        boolean allows(SupportSocketHub.Change change) {
            return switch (scope) {
                case CUSTOMER -> subject.equals(change.customerId());
                case PLATFORM -> change.organizationId() == null;
                case PROVIDER -> organization != null && organization.equals(change.organizationId());
            };
        }

        boolean matchesAccount(IdentityAccount account) {
            if (account.status() != IdentityAccountStatus.ACTIVE || version != account.tokenVersion()
                    || account.roles().contains("PROVIDER_PILOT")) return false;
            return switch (scope) {
                case CUSTOMER -> account.roles().contains(SupportSubjects.CUSTOMER);
                case PLATFORM -> account.roles().contains(SupportSubjects.PLATFORM_SUPPORT)
                        || account.roles().contains(SupportSubjects.PLATFORM_OPERATOR);
                case PROVIDER -> organization != null && organization.equals(account.organizationId())
                        && account.roles().contains(SupportSubjects.PROVIDER_OPERATOR);
            };
        }
    }

    private final JdbcTemplate jdbc;
    private final IdentityAccountPort identities;
    private final AccountStatePort accounts;
    private final SecureRandom random = new SecureRandom();

    SupportSocketTickets(JdbcTemplate jdbc, IdentityAccountPort identities, AccountStatePort accounts) {
        this.jdbc = jdbc;
        this.identities = identities;
        this.accounts = accounts;
    }

    @Transactional
    public String issue(Authentication auth, Scope scope) {
        if (scope == null) throw new IllegalArgumentException("scope is required");
        SupportSubjects.Subject subject = switch (scope) {
            case CUSTOMER -> SupportSubjects.customer(auth);
            case PLATFORM -> SupportSubjects.platformSupport(auth);
            case PROVIDER -> SupportSubjects.providerOperator(auth);
        };
        if (!(auth.getPrincipal() instanceof Jwt jwt) || jwt.getExpiresAt() == null
                || !jwt.getExpiresAt().isAfter(Instant.now())) {
            throw new AccessDeniedException("session expired");
        }
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String ticket = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        String sid = jwt.getClaimAsString("sid");
        jdbc.update("DELETE FROM support_socket_ticket WHERE expires_at <= now()");
        jdbc.update("""
                INSERT INTO support_socket_ticket
                    (ticket_hash, scope, subject_id, organization_id, token_version, session_id, access_expires_at, expires_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, now() + (? * interval '1 second'))
                """, hash(ticket), scope.name(), subject.subjectId(), subject.organizationId(),
                ((Number) jwt.getClaims().get("tokenVersion")).intValue(), sid == null ? null : UUID.fromString(sid),
                Timestamp.from(jwt.getExpiresAt()), TTL_SECONDS);
        return ticket;
    }

    Grant take(String ticket) {
        if (ticket == null || !ticket.matches("[A-Za-z0-9_-]{43}")) return null;
        return jdbc.query("""
                DELETE FROM support_socket_ticket WHERE ticket_hash = ? AND expires_at > now() AND access_expires_at > now()
                RETURNING scope, subject_id, organization_id, token_version, session_id, access_expires_at
                """, (r, i) -> new Grant(Scope.valueOf(r.getString(1)), r.getObject(2, UUID.class),
                r.getObject(3, UUID.class), r.getInt(4), r.getObject(5, UUID.class), r.getTimestamp(6).toInstant()),
                hash(ticket)).stream().findFirst().orElse(null);
    }

    boolean active(Grant grant) {
        return activeAccount(grant).isPresent();
    }

    Optional<IdentityAccount> activeAccount(Grant grant) {
        if (!grant.expiresAt().isAfter(Instant.now())
                || (grant.sessionId() != null && !accounts.isSessionActive(grant.sessionId(), grant.subject()))) {
            return Optional.empty();
        }
        return identities.findBySubjectId(grant.subject()).filter(grant::matchesAccount);
    }

    private static String hash(String ticket) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(ticket.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
