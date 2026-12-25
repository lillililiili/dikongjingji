package com.lowaltitude.inspection.identity.application;

import java.util.UUID;

import com.lowaltitude.inspection.bootstrap.api.ApiError;
import com.lowaltitude.inspection.identity.application.ProviderStaffService.StaffCreatedView;
import com.lowaltitude.inspection.identity.application.ProviderStaffService.StaffListView;
import com.lowaltitude.inspection.identity.application.ProviderStaffService.StaffView;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商家 / 服务商工作台「员工账号管理」控制器（契约 contracts/openapi-provider-staff.yaml 1.0.0）。
 */
@RestController
@RequestMapping("/api/v1/provider/staff")
public class ProviderStaffController {

    private final ProviderStaffService service;

    public ProviderStaffController(ProviderStaffService service) {
        this.service = service;
    }

    @GetMapping
    public StaffListView list(Authentication authentication) {
        Actor actor = actor(authentication);
        return service.list(actor.organizationId(), actor.userId());
    }

    @PostMapping
    public ResponseEntity<StaffCreatedView> create(
            Authentication authentication,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestBody CreateRequest request
    ) {
        if (request == null) {
            throw new IllegalArgumentException("request body is required");
        }
        Actor actor = actor(authentication);
        StaffCreatedView created = service.create(actor.organizationId(), actor.userId(), idempotencyKey,
                request.loginName(), request.displayName(), request.role());
        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(created);
    }

    @PutMapping("/{userId}")
    public StaffView update(
            Authentication authentication,
            @PathVariable UUID userId,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestHeader("If-Match") String ifMatch,
            @RequestBody UpdateRequest request
    ) {
        if (request == null) {
            throw new IllegalArgumentException("request body is required");
        }
        Actor actor = actor(authentication);
        return service.update(actor.organizationId(), actor.userId(), userId, idempotencyKey,
                parseIfMatch(ifMatch), request.displayName(), request.role());
    }

    @PutMapping("/{userId}/status")
    public StaffView changeStatus(
            Authentication authentication,
            @PathVariable UUID userId,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestHeader("If-Match") String ifMatch,
            @RequestBody StatusRequest request
    ) {
        if (request == null) {
            throw new IllegalArgumentException("request body is required");
        }
        Actor actor = actor(authentication);
        return service.changeStatus(actor.organizationId(), actor.userId(), userId, idempotencyKey,
                parseIfMatch(ifMatch), request.status());
    }

    @PostMapping("/{userId}/reset-password")
    public ResponseEntity<StaffCreatedView> resetPassword(
            Authentication authentication,
            @PathVariable UUID userId,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestHeader("If-Match") String ifMatch
    ) {
        Actor actor = actor(authentication);
        StaffCreatedView reset = service.resetPassword(actor.organizationId(), actor.userId(), userId,
                idempotencyKey, parseIfMatch(ifMatch));
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(reset);
    }

    @DeleteMapping("/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(
            Authentication authentication,
            @PathVariable UUID userId,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestHeader("If-Match") String ifMatch
    ) {
        Actor actor = actor(authentication);
        service.delete(actor.organizationId(), actor.userId(), userId, idempotencyKey, parseIfMatch(ifMatch));
    }

    @ExceptionHandler(ProviderStaffException.class)
    public ResponseEntity<ApiError> handleStaffException(
            ProviderStaffException exception,
            HttpServletRequest request
    ) {
        ProviderStaffException.Error error = exception.error();
        String traceId = request.getHeader("X-Request-Id");
        if (traceId == null || traceId.isBlank() || traceId.length() > 80) {
            traceId = UUID.randomUUID().toString();
        }
        return ResponseEntity.status(error.httpStatus())
                .body(new ApiError(error.code(), error.message(), traceId));
    }

    static int parseIfMatch(String header) {
        if (header == null || header.isBlank()) {
            throw new IllegalArgumentException("If-Match is required");
        }
        String cleaned = header.strip();
        if (cleaned.startsWith("\"") && cleaned.endsWith("\"") && cleaned.length() >= 2) {
            cleaned = cleaned.substring(1, cleaned.length() - 1).strip();
        }
        try {
            int version = Integer.parseInt(cleaned);
            if (version < 0) {
                throw new IllegalArgumentException("If-Match version must be non-negative");
            }
            return version;
        } catch (NumberFormatException invalid) {
            throw new IllegalArgumentException("If-Match is invalid", invalid);
        }
    }

    static Actor actor(Authentication authentication) {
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
            } catch (IllegalArgumentException invalidUuid) {
                throw new AccessDeniedException("invalid subject claims", invalidUuid);
            }
        }
        throw new AccessDeniedException("authentication is required");
    }

    record Actor(UUID userId, UUID organizationId) {
    }

    public record CreateRequest(String loginName, String displayName, String role) {
    }

    public record UpdateRequest(String displayName, String role) {
    }

    public record StatusRequest(String status) {
    }
}
