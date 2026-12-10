package com.lowaltitude.inspection.identity.application;

import java.util.UUID;

import com.lowaltitude.inspection.identity.application.OpsProcurementService.AccountInput;
import com.lowaltitude.inspection.identity.application.OpsProcurementService.GrantResult;
import com.lowaltitude.inspection.identity.application.OpsProcurementService.View;
import com.lowaltitude.inspection.identity.application.OrganizationOnboardingService.Operator;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.OpsActors;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public final class OpsProcurementController {
    private static final String ORGANIZATION = "/api/v1/ops/organizations/{organizationId}";
    private static final String PROCUREMENT = ORGANIZATION + "/procurement";
    private static final String MEMBERS = PROCUREMENT + "/members";
    private static final String MEMBER = MEMBERS + "/{accountId}";
    private final OpsActors actors;
    private final OpsProcurementService service;

    public OpsProcurementController(OpsActors actors, OpsProcurementService service) {
        this.actors = actors;
        this.service = service;
    }

    @GetMapping(PROCUREMENT)
    public View view(Authentication authentication, @PathVariable UUID organizationId) {
        actors.operator(authentication);
        return service.read(organizationId);
    }

    record OpenRequest(String creditCode, String loginName, Boolean createAccount, String displayName) {}
    record MemberRequest(String loginName, Boolean createAccount, String displayName, String role) {}
    record RoleRequest(String role) {}

    @PostMapping(PROCUREMENT)
    public ResponseEntity<GrantResult> open(Authentication authentication, @PathVariable UUID organizationId,
                                            @RequestBody OpenRequest request) {
        Operator operator = operator(authentication);
        var account = account(request.loginName(), request.createAccount(), request.displayName());
        return noStore(service.open(organizationId, request.creditCode(), account, operator));
    }

    @PostMapping(MEMBERS)
    public ResponseEntity<GrantResult> add(Authentication authentication, @PathVariable UUID organizationId,
                                           @RequestBody MemberRequest request) {
        Operator operator = operator(authentication);
        var account = account(request.loginName(), request.createAccount(), request.displayName());
        return noStore(service.add(organizationId, account, request.role(), operator));
    }

    @PutMapping(MEMBER)
    public View changeRole(Authentication authentication, @PathVariable UUID organizationId,
                           @PathVariable UUID accountId, @RequestBody RoleRequest request) {
        return service.changeRole(organizationId, accountId, request.role(), operator(authentication));
    }

    @DeleteMapping(MEMBER)
    public View remove(Authentication authentication, @PathVariable UUID organizationId, @PathVariable UUID accountId) {
        return service.remove(organizationId, accountId, operator(authentication));
    }

    @PostMapping(ORGANIZATION + "/operating")
    public View startOperating(Authentication authentication, @PathVariable UUID organizationId) {
        return service.startOperating(organizationId, operator(authentication));
    }

    private Operator operator(Authentication authentication) {
        OpsActor actor = actors.operator(authentication);
        return new Operator(actor.accountId(), actor.displayName());
    }

    private static AccountInput account(String login, Boolean create, String name) {
        if (create == null) throw new IllegalArgumentException("account selection mode is required");
        return new AccountInput(login, create, name);
    }

    private static ResponseEntity<GrantResult> noStore(GrantResult result) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
    }
}
