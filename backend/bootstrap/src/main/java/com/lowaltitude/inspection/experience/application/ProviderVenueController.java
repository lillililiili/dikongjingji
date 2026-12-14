package com.lowaltitude.inspection.experience.application;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.experience.application.OpsVenueController.DeviceRequest;
import com.lowaltitude.inspection.experience.application.OpsVenueController.GenerateSessionsRequest;
import com.lowaltitude.inspection.experience.application.OpsVenueController.ProjectRequest;
import com.lowaltitude.inspection.experience.application.OpsVenueController.SessionRequest;
import com.lowaltitude.inspection.experience.application.OpsVenueController.StatusRequest;
import com.lowaltitude.inspection.experience.application.OpsVenueController.TransitionRequest;
import com.lowaltitude.inspection.experience.application.OpsVenueController.VenueRequest;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsService;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsViews.OpsVenueDetailView;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsViews.OpsVenuePageView;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsViews.OpsVenueSessionView;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsViews.OpsVenueSessionsGeneratedView;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsViews.ProviderVenueBookingPage;
import com.lowaltitude.inspection.ops.OpsActors;
import com.lowaltitude.inspection.ops.ProviderActor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 机构工作台“体验场馆”与“场馆预约单”（契约 contracts/openapi-provider-supply.yaml 1.0.0）：
 * 仅限本机构（operator_id == token.organizationId）名下场馆、项目、排期、馆内设备及预约单查询。
 */
@RestController
public final class ProviderVenueController {

    private static final String VENUES = "/api/v1/provider/venues";
    private static final String VENUE = VENUES + "/{venueId}";

    private final VenueOpsService service;
    private final OpsActors actors;

    public ProviderVenueController(VenueOpsService service, OpsActors actors) {
        this.service = service;
        this.actors = actors;
    }

    @GetMapping(VENUES)
    public OpsVenuePageView venues(
            Authentication authentication,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String cityCode,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        ProviderActor actor = actors.provider(authentication);
        return service.venuesForOperator(actor.organizationId(), keyword, cityCode, status, page, size);
    }

    @PostMapping(VENUES)
    public ResponseEntity<OpsVenueDetailView> create(
            Authentication authentication,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestBody VenueRequest request
    ) {
        ProviderActor actor = actors.provider(authentication);
        VenueOpsService.Created created = service.createVenueForOperator(actor.organizationId(), idempotencyKey,
                request.draft(), operator(actor));
        return ResponseEntity.status(created.created() ? 201 : 200).body(created.venue());
    }

    @GetMapping(VENUE)
    public OpsVenueDetailView venue(Authentication authentication, @PathVariable UUID venueId) {
        ProviderActor actor = actors.provider(authentication);
        return service.venueForOperator(actor.organizationId(), venueId);
    }

    @PutMapping(VENUE)
    public OpsVenueDetailView update(Authentication authentication, @PathVariable UUID venueId,
                                     @RequestBody VenueRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.updateVenueForOperator(actor.organizationId(), venueId, request.draft(), request.version(),
                operator(actor));
    }

    @DeleteMapping(VENUE)
    public ResponseEntity<Void> delete(Authentication authentication, @PathVariable UUID venueId,
                                       @RequestParam int version) {
        ProviderActor actor = actors.provider(authentication);
        service.deleteVenueForOperator(actor.organizationId(), venueId, version, operator(actor));
        return ResponseEntity.noContent().build();
    }

    @PostMapping(VENUE + "/publish")
    public OpsVenueDetailView publish(Authentication authentication, @PathVariable UUID venueId,
                                      @RequestBody TransitionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.publishForOperator(actor.organizationId(), venueId, request.version(), request.note(),
                operator(actor));
    }

    @PostMapping(VENUE + "/offline")
    public OpsVenueDetailView offline(Authentication authentication, @PathVariable UUID venueId,
                                      @RequestBody TransitionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.offlineForOperator(actor.organizationId(), venueId, request.version(), request.note(),
                operator(actor));
    }

    @PostMapping(VENUE + "/projects")
    public ResponseEntity<OpsVenueDetailView> createProject(
            Authentication authentication,
            @PathVariable UUID venueId,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestBody ProjectRequest request
    ) {
        ProviderActor actor = actors.provider(authentication);
        VenueOpsService.Created created = service.createProjectForOperator(actor.organizationId(), venueId,
                idempotencyKey, request.draft(), operator(actor));
        return ResponseEntity.status(created.created() ? 201 : 200).body(created.venue());
    }

    @PutMapping(VENUE + "/projects/{projectId}")
    public OpsVenueDetailView updateProject(Authentication authentication, @PathVariable UUID venueId,
                                            @PathVariable UUID projectId, @RequestBody ProjectRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.updateProjectForOperator(actor.organizationId(), venueId, projectId, request.draft(),
                request.version(), operator(actor));
    }

    @PutMapping(VENUE + "/projects/{projectId}/status")
    public OpsVenueDetailView projectStatus(Authentication authentication, @PathVariable UUID venueId,
                                            @PathVariable UUID projectId, @RequestBody StatusRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.changeProjectStatusForOperator(actor.organizationId(), venueId, projectId, request.status(),
                request.version(), operator(actor));
    }

    @DeleteMapping(VENUE + "/projects/{projectId}")
    public OpsVenueDetailView deleteProject(Authentication authentication, @PathVariable UUID venueId,
                                            @PathVariable UUID projectId, @RequestParam int version) {
        ProviderActor actor = actors.provider(authentication);
        return service.deleteProjectForOperator(actor.organizationId(), venueId, projectId, version, operator(actor));
    }

    @GetMapping(VENUE + "/projects/{projectId}/sessions")
    public List<OpsVenueSessionView> sessions(
            Authentication authentication,
            @PathVariable UUID venueId,
            @PathVariable UUID projectId,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to
    ) {
        ProviderActor actor = actors.provider(authentication);
        return service.sessionsForOperator(actor.organizationId(), venueId, projectId, from, to);
    }

    @PostMapping(VENUE + "/projects/{projectId}/sessions")
    public ResponseEntity<OpsVenueSessionView> createSession(Authentication authentication, @PathVariable UUID venueId,
                                                             @PathVariable UUID projectId,
                                                             @RequestBody SessionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return ResponseEntity.status(201).body(service.createSessionForOperator(actor.organizationId(), venueId,
                projectId, request.draft(), operator(actor)));
    }

    @PostMapping(VENUE + "/projects/{projectId}/sessions/generate")
    public OpsVenueSessionsGeneratedView generate(Authentication authentication, @PathVariable UUID venueId,
                                                  @PathVariable UUID projectId,
                                                  @RequestBody GenerateSessionsRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.generateSessionsForOperator(actor.organizationId(), venueId, projectId,
                request.plan(),
                operator(actor));
    }

    @PutMapping(VENUE + "/sessions/{sessionId}")
    public OpsVenueSessionView updateSession(Authentication authentication, @PathVariable UUID venueId,
                                             @PathVariable UUID sessionId, @RequestBody SessionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.updateSessionForOperator(actor.organizationId(), venueId, sessionId, request.draft(),
                request.version(), operator(actor));
    }

    @PostMapping(VENUE + "/sessions/{sessionId}/stop-sale")
    public OpsVenueSessionView stopSale(Authentication authentication, @PathVariable UUID venueId,
                                        @PathVariable UUID sessionId, @RequestBody TransitionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.stopSaleForOperator(actor.organizationId(), venueId, sessionId, request.version(),
                operator(actor));
    }

    @PostMapping(VENUE + "/sessions/{sessionId}/resume-sale")
    public OpsVenueSessionView resumeSale(Authentication authentication, @PathVariable UUID venueId,
                                          @PathVariable UUID sessionId, @RequestBody TransitionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.resumeSaleForOperator(actor.organizationId(), venueId, sessionId, request.version(),
                operator(actor));
    }

    @PostMapping(VENUE + "/sessions/{sessionId}/cancel")
    public OpsVenueSessionView cancelSession(Authentication authentication, @PathVariable UUID venueId,
                                             @PathVariable UUID sessionId, @RequestBody TransitionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.cancelSessionForOperator(actor.organizationId(), venueId, sessionId, request.version(),
                operator(actor));
    }

    @PostMapping(VENUE + "/devices")
    public ResponseEntity<OpsVenueDetailView> createDevice(
            Authentication authentication,
            @PathVariable UUID venueId,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestBody DeviceRequest request
    ) {
        ProviderActor actor = actors.provider(authentication);
        VenueOpsService.Created created = service.createDeviceForOperator(actor.organizationId(), venueId,
                idempotencyKey, request.draft(), operator(actor));
        return ResponseEntity.status(created.created() ? 201 : 200).body(created.venue());
    }

    @PutMapping(VENUE + "/devices/{deviceId}")
    public OpsVenueDetailView updateDevice(Authentication authentication, @PathVariable UUID venueId,
                                           @PathVariable UUID deviceId, @RequestBody DeviceRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.updateDeviceForOperator(actor.organizationId(), venueId, deviceId, request.draft(),
                request.version(), operator(actor));
    }

    @PutMapping(VENUE + "/devices/{deviceId}/status")
    public OpsVenueDetailView deviceStatus(Authentication authentication, @PathVariable UUID venueId,
                                           @PathVariable UUID deviceId, @RequestBody StatusRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.changeDeviceStatusForOperator(actor.organizationId(), venueId, deviceId, request.status(),
                request.version(), operator(actor));
    }

    @DeleteMapping(VENUE + "/devices/{deviceId}")
    public OpsVenueDetailView deleteDevice(Authentication authentication, @PathVariable UUID venueId,
                                           @PathVariable UUID deviceId, @RequestParam int version) {
        ProviderActor actor = actors.provider(authentication);
        return service.deleteDeviceForOperator(actor.organizationId(), venueId, deviceId, version, operator(actor));
    }

    @GetMapping("/api/v1/provider/venue-bookings")
    public ProviderVenueBookingPage bookings(
            Authentication authentication,
            @RequestParam(required = false) UUID venueId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String keyword,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        ProviderActor actor = actors.provider(authentication);
        return service.operatorBookings(actor.organizationId(), venueId, status, keyword, page, size);
    }

    private static VenueOpsService.Operator operator(ProviderActor actor) {
        return new VenueOpsService.Operator(actor.accountId(), actor.displayName());
    }
}
