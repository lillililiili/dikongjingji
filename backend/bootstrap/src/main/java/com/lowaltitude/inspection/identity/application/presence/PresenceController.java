package com.lowaltitude.inspection.identity.application.presence;

import java.time.OffsetDateTime;
import java.util.UUID;

import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.PresenceHeartbeatResponse;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 客户端前台活跃时长心跳与离线截断接口（契约 contracts/openapi-presence.yaml 1.0.0）。
 */
@RestController
@RequestMapping("/api/v1/presence")
public class PresenceController {

    private final PresenceService presenceService;

    public PresenceController(PresenceService presenceService) {
        this.presenceService = presenceService;
    }

    @PostMapping("/heartbeat")
    public PresenceHeartbeatResponse heartbeat(
            Authentication authentication,
            @RequestBody HeartbeatRequest request
    ) {
        if (request == null) {
            throw new IllegalArgumentException("request body is required");
        }
        TokenSubject subject = subjectOf(authentication);
        return presenceService.heartbeat(
                subject.userId(),
                subject.sessionId(),
                subject.enterpriseId(),
                request.clientInstanceId(),
                request.terminal(),
                request.idleSeconds(),
                request.mediaPlaying(),
                request.previousLeaveAt());
    }

    @PostMapping("/leave")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void leave(
            Authentication authentication,
            @RequestBody LeaveRequest request
    ) {
        if (request == null) {
            throw new IllegalArgumentException("request body is required");
        }
        TokenSubject subject = subjectOf(authentication);
        presenceService.leave(
                subject.userId(),
                request.clientInstanceId(),
                request.terminal(),
                request.reason());
    }

    /** 每 60 秒清理超过 75 秒无心跳的异常断连会话。 */
    @Scheduled(fixedDelay = 60_000L, initialDelay = 60_000L)
    public void reapStaleSessions() {
        presenceService.reapExpiredSessions();
    }

    static TokenSubject subjectOf(Authentication authentication) {
        Object principal = authentication == null ? null : authentication.getPrincipal();
        if (principal instanceof CurrentSubject current) {
            return new TokenSubject(current.subjectId(), null, null);
        }
        if (principal instanceof Jwt jwt) {
            try {
                UUID userId = UUID.fromString(jwt.getClaimAsString("subjectId"));
                String sid = jwt.getClaimAsString("sid");
                String identity = jwt.getClaimAsString("identity");
                return new TokenSubject(
                        userId,
                        sid == null || sid.isBlank() ? null : UUID.fromString(sid),
                        identity == null || identity.isBlank() ? null : UUID.fromString(identity));
            } catch (RuntimeException invalid) {
                throw new AccessDeniedException("authenticated subject is invalid", invalid);
            }
        }
        throw new AccessDeniedException("authenticated subject is required");
    }

    record TokenSubject(UUID userId, UUID sessionId, UUID enterpriseId) {
    }

    public record HeartbeatRequest(
            String clientInstanceId,
            String terminal,
            Integer idleSeconds,
            Boolean mediaPlaying,
            OffsetDateTime previousLeaveAt
    ) {
    }

    public record LeaveRequest(
            String clientInstanceId,
            String terminal,
            String reason
    ) {
    }
}
