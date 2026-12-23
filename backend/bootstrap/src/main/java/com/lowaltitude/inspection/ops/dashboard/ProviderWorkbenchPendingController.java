package com.lowaltitude.inspection.ops.dashboard;

import com.lowaltitude.inspection.bootstrap.security.WorkbenchAccess;
import com.lowaltitude.inspection.ops.OpsActors;
import com.lowaltitude.inspection.ops.ProviderActor;
import com.lowaltitude.inspection.ops.dashboard.ProviderWorkbenchPendingService.ProviderWorkbenchPendingView;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 机构工作台（PROVIDER_OPERATOR）待处理业务汇总接口（契约 contracts/openapi-provider-workbench-pending.yaml 1.0.0）。
 */
@RestController
public final class ProviderWorkbenchPendingController {

    private final ProviderWorkbenchPendingService pendingService;
    private final OpsActors actors;
    private final WorkbenchAccess access;

    public ProviderWorkbenchPendingController(ProviderWorkbenchPendingService pendingService, OpsActors actors, WorkbenchAccess access) {
        this.access = access;
        this.pendingService = pendingService;
        this.actors = actors;
    }

    @GetMapping("/api/v1/provider/workbench/pending")
    public ProviderWorkbenchPendingView pending(Authentication authentication) {
        ProviderActor actor = actors.provider(authentication);
        return pendingService.pending(actor.organizationId(), access.has("MERCHANT"), access.has("SERVICE_PROVIDER"));
    }
}
