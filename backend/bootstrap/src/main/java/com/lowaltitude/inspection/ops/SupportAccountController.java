package com.lowaltitude.inspection.ops;

import java.util.UUID;

import com.lowaltitude.inspection.bootstrap.api.ApiError;
import com.lowaltitude.inspection.identity.application.SupportAccountService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
@RequestMapping("/api/v1/ops/support-accounts")
public class SupportAccountController {
    private final OpsActors actors;
    private final SupportAccountService service;

    public SupportAccountController(OpsActors actors, SupportAccountService service) {
        this.actors = actors;
        this.service = service;
    }

    @GetMapping
    public SupportAccountService.Page list(Authentication auth, @RequestParam(defaultValue = "1") int page,
                                           @RequestParam(defaultValue = "20") int size) {
        return service.list(actors.operator(auth).accountId(), page, size);
    }

    record CreateRequest(String loginName, String displayName, String password) {
        @Override public String toString() { return "CreateRequest[redacted]"; }
    }

    @PostMapping
    public SupportAccountService.Created create(Authentication auth, @RequestHeader("Idempotency-Key") UUID key,
                                                @RequestBody CreateRequest request) {
        return service.create(actors.operator(auth).accountId(), key, request.loginName(), request.displayName(), request.password());
    }

    @PostMapping("/{id}/disable")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disable(Authentication auth, @PathVariable UUID id,
                        @RequestHeader("Idempotency-Key") UUID key) {
        service.disable(actors.operator(auth).accountId(), id, key);
    }

    @ExceptionHandler(SupportAccountService.InactiveOperator.class)
    @ResponseStatus(HttpStatus.FORBIDDEN)
    public ApiError inactiveOperator() {
        return new ApiError("COMMON_FORBIDDEN", "仅在用的平台运营可管理客服账号", UUID.randomUUID().toString());
    }
}
