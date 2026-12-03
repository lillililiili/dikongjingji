package com.lowaltitude.inspection.application.catalog;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.application.catalog.InspectionCatalogOpsService.CategoryView;
import com.lowaltitude.inspection.application.catalog.InspectionCatalogOpsService.ServiceDetailView;
import com.lowaltitude.inspection.application.catalog.InspectionCatalogOpsService.ServicePageView;
import com.lowaltitude.inspection.application.catalog.OpsInspectionCatalogController.ServiceRequest;
import com.lowaltitude.inspection.application.catalog.OpsInspectionCatalogController.VersionRequest;
import com.lowaltitude.inspection.ops.OpsActors;
import com.lowaltitude.inspection.ops.ProviderActor;
import com.lowaltitude.inspection.ops.common.OpsChangeView;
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
 * 机构工作台“巡检服务目录”（契约 contracts/openapi-provider-supply.yaml 1.0.0）：
 * 仅限本服务商（provider_id == token.organizationId）名下巡检服务的维护与上下架；类目为只读选项。
 */
@RestController
public final class ProviderInspectionCatalogController {

    private static final String CATEGORIES = "/api/v1/provider/inspection/categories";
    private static final String SERVICES = "/api/v1/provider/inspection/services";
    private static final String SERVICE = SERVICES + "/{serviceId}";

    private final InspectionCatalogOpsService service;
    private final OpsActors actors;

    public ProviderInspectionCatalogController(InspectionCatalogOpsService service, OpsActors actors) {
        this.service = service;
        this.actors = actors;
    }

    @GetMapping(CATEGORIES)
    public List<CategoryView> categories(Authentication authentication) {
        actors.provider(authentication);
        return service.categories();
    }

    @GetMapping(SERVICES)
    public ServicePageView services(
            Authentication authentication,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String categoryCode,
            @RequestParam(required = false) String cityCode,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        ProviderActor actor = actors.provider(authentication);
        return service.servicesForProvider(actor.organizationId(), keyword, categoryCode, cityCode, status, page, size);
    }

    @PostMapping(SERVICES)
    public ResponseEntity<ServiceDetailView> createService(Authentication authentication,
                                                           @RequestBody ServiceRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return ResponseEntity.status(201).body(service.createServiceForProvider(actor.organizationId(),
                request.draft(), actor.accountId(), actor.displayName()));
    }

    @GetMapping(SERVICE)
    public ServiceDetailView service(Authentication authentication, @PathVariable UUID serviceId) {
        ProviderActor actor = actors.provider(authentication);
        return service.serviceForProvider(actor.organizationId(), serviceId);
    }

    @DeleteMapping(SERVICE)
    public ResponseEntity<Void> deleteUnused(Authentication authentication, @PathVariable UUID serviceId,
                                             @RequestParam int version) {
        ProviderActor actor = actors.provider(authentication);
        service.deleteUnusedForProvider(actor.organizationId(), serviceId, version, actor.accountId(),
                actor.displayName());
        return ResponseEntity.noContent().build();
    }

    @PutMapping(SERVICE)
    public ServiceDetailView updateService(Authentication authentication, @PathVariable UUID serviceId,
                                           @RequestBody ServiceRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.updateServiceForProvider(actor.organizationId(), serviceId, request.draft(), request.version(),
                actor.accountId(), actor.displayName());
    }

    @PostMapping(SERVICE + "/publish")
    public ServiceDetailView publish(Authentication authentication, @PathVariable UUID serviceId,
                                     @RequestBody VersionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.publishForProvider(actor.organizationId(), serviceId, request.version(), actor.accountId(),
                actor.displayName());
    }

    @PostMapping(SERVICE + "/offline")
    public ServiceDetailView offline(Authentication authentication, @PathVariable UUID serviceId,
                                     @RequestBody VersionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.offlineForProvider(actor.organizationId(), serviceId, request.version(), actor.accountId(),
                actor.displayName());
    }

    @GetMapping(SERVICE + "/changes")
    public List<OpsChangeView> serviceChanges(Authentication authentication, @PathVariable UUID serviceId) {
        ProviderActor actor = actors.provider(authentication);
        return service.serviceChangesForProvider(actor.organizationId(), serviceId);
    }
}
