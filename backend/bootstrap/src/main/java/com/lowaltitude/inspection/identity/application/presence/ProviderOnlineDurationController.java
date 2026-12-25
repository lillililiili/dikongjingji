package com.lowaltitude.inspection.identity.application.presence;

import java.time.LocalDate;
import java.util.UUID;

import com.lowaltitude.inspection.bootstrap.api.ApiError;
import com.lowaltitude.inspection.identity.application.ProviderStaffException;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.SubjectDailyDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.SubjectSessionPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.TeamMemberDurationPage;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商家 / 服务商工作台「团队在线时长」控制器（契约 contracts/openapi-provider-online-duration.yaml 1.0.0）。
 * 仅本机构在用的机构管理员（PROVIDER_ADMIN）可访问，普通员工返回 403 COMMON_FORBIDDEN。
 */
@RestController
@RequestMapping("/api/v1/provider/online-duration")
public class ProviderOnlineDurationController {

    private final OnlineDurationQueryService queryService;

    public ProviderOnlineDurationController(OnlineDurationQueryService queryService) {
        this.queryService = queryService;
    }

    @GetMapping("/members")
    public TeamMemberDurationPage listMembers(
            Authentication authentication,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String memberKind,
            @RequestParam(required = false) String memberStatus,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        Actor actor = actor(authentication);
        return queryService.listProviderTeamMembers(
                actor.organizationId(), actor.userId(), from, to, q, memberKind, memberStatus, sort, page, size);
    }

    @GetMapping("/members/{userId}/daily")
    public ResponseEntity<?> listMemberDaily(
            Authentication authentication,
            @PathVariable UUID userId,
            @RequestParam(required = false) String identityKind,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            HttpServletRequest request
    ) {
        Actor actor = actor(authentication);
        return queryService.listProviderMemberDaily(
                        actor.organizationId(), actor.userId(), userId, identityKind, from, to, page, size)
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElseGet(() -> notFound(request));
    }

    @GetMapping("/members/{userId}/sessions")
    public ResponseEntity<?> listMemberSessions(
            Authentication authentication,
            @PathVariable UUID userId,
            @RequestParam(required = false) String identityKind,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            HttpServletRequest request
    ) {
        Actor actor = actor(authentication);
        return queryService.listProviderMemberSessions(
                        actor.organizationId(), actor.userId(), userId, identityKind, from, to, page, size)
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElseGet(() -> notFound(request));
    }

    @ExceptionHandler(ProviderStaffException.class)
    public ResponseEntity<ApiError> handleStaffException(
            ProviderStaffException exception,
            HttpServletRequest request
    ) {
        ProviderStaffException.Error error = exception.error();
        return ResponseEntity.status(error.httpStatus())
                .body(new ApiError(error.code(), error.message(), traceId(request)));
    }

    private static ResponseEntity<ApiError> notFound(HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(new ApiError("COMMON_NOT_FOUND", "团队成员不存在", traceId(request)));
    }

    private static String traceId(HttpServletRequest request) {
        String id = request.getHeader("X-Request-Id");
        return id == null || id.isBlank() || id.length() > 80 ? UUID.randomUUID().toString() : id;
    }

    private static Actor actor(Authentication authentication) {
        Object principal = authentication == null ? null : authentication.getPrincipal();
        if (principal instanceof CurrentSubject subject) {
            if (!subject.roles().contains("PROVIDER_ADMIN") || subject.organizationId() == null) {
                throw new AccessDeniedException("provider admin role is required");
            }
            return new Actor(subject.subjectId(), subject.organizationId());
        }
        if (principal instanceof Jwt jwt) {
            var roles = jwt.getClaimAsStringList("roles");
            String org = jwt.getClaimAsString("organizationId");
            String sub = jwt.getClaimAsString("subjectId");
            if (roles == null || !roles.contains("PROVIDER_ADMIN") || org == null || sub == null) {
                throw new AccessDeniedException("provider admin role is required");
            }
            try {
                return new Actor(UUID.fromString(sub), UUID.fromString(org));
            } catch (IllegalArgumentException invalid) {
                throw new AccessDeniedException("invalid subject claims", invalid);
            }
        }
        throw new AccessDeniedException("authentication is required");
    }

    record Actor(UUID userId, UUID organizationId) {
    }
}
