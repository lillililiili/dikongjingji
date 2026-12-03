package com.lowaltitude.inspection.proservice.application;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.ops.OpsActors;
import com.lowaltitude.inspection.ops.ProviderActor;
import com.lowaltitude.inspection.ops.common.OpsChangeView;
import com.lowaltitude.inspection.proservice.application.OpsProServiceController.ServiceRequest;
import com.lowaltitude.inspection.proservice.application.OpsProServiceController.VersionRequest;
import com.lowaltitude.inspection.proservice.application.ProServiceOpsService.DetailView;
import com.lowaltitude.inspection.proservice.application.ProServiceOpsService.PageView;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 机构工作台“专业服务目录”（契约 contracts/openapi-provider-supply.yaml 1.0.0）：
 * 仅限本服务商（provider_id == token.organizationId）名下航拍、测绘、设备维护、技术支持服务的维护与上下架。
 */
@RestController
public final class ProviderProServiceController {

    private static final String SERVICES = "/api/v1/provider/pro-services";
    private static final String SERVICE = SERVICES + "/{serviceId}";

    private final ProServiceOpsService service;
    private final OpsActors actors;

    public ProviderProServiceController(ProServiceOpsService service, OpsActors actors) {
        this.service = service;
        this.actors = actors;
    }

    @GetMapping(SERVICES)
    public PageView services(
            Authentication authentication,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String type,
            @RequestParam(required = false) String cityCode,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        ProviderActor actor = actors.provider(authentication);
        return service.servicesForProvider(actor.organizationId(), keyword, type, cityCode, status, page, size);
    }

    @PostMapping(SERVICES)
    public ResponseEntity<DetailView> create(Authentication authentication, @RequestBody ServiceRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return ResponseEntity.status(201).body(service.createForProvider(actor.organizationId(), request.draft(),
                actor.accountId(), actor.displayName()));
    }

    @GetMapping(SERVICE)
    public DetailView service(Authentication authentication, @PathVariable UUID serviceId) {
        ProviderActor actor = actors.provider(authentication);
        return service.serviceForProvider(actor.organizationId(), serviceId);
    }

    @PutMapping(SERVICE)
    public DetailView update(Authentication authentication, @PathVariable UUID serviceId,
                             @RequestBody ServiceRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.updateForProvider(actor.organizationId(), serviceId, request.draft(), request.version(),
                actor.accountId(), actor.displayName());
    }

    @DeleteMapping(SERVICE)
    public ProServiceOpsService.DeletedDraft delete(Authentication authentication, @PathVariable UUID serviceId,
                                                    @RequestParam Integer version) {
        ProviderActor actor = actors.provider(authentication);
        service.deleteDraftForProvider(actor.organizationId(), serviceId, version, actor.accountId(),
                actor.displayName());
        return new ProServiceOpsService.DeletedDraft(serviceId);
    }

    @PostMapping(SERVICE + "/publish")
    public DetailView publish(Authentication authentication, @PathVariable UUID serviceId,
                              @RequestBody VersionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.publishForProvider(actor.organizationId(), serviceId, request.version(), actor.accountId(),
                actor.displayName());
    }

    @PostMapping(SERVICE + "/offline")
    public DetailView offline(Authentication authentication, @PathVariable UUID serviceId,
                              @RequestBody VersionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.offlineForProvider(actor.organizationId(), serviceId, request.version(), actor.accountId(),
                actor.displayName());
    }

    @GetMapping(SERVICE + "/changes")
    public List<OpsChangeView> changes(Authentication authentication, @PathVariable UUID serviceId) {
        ProviderActor actor = actors.provider(authentication);
        return service.changesForProvider(actor.organizationId(), serviceId);
    }
}
