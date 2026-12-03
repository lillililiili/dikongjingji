package com.lowaltitude.inspection.activity.application;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.activity.application.OpsActivityController.ActivityRequest;
import com.lowaltitude.inspection.activity.application.OpsActivityController.SessionRequest;
import com.lowaltitude.inspection.activity.application.OpsActivityController.VersionRequest;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsService;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsViews.OpsActivityDeletedView;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsViews.OpsActivityPageView;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsViews.OpsActivityView;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsViews.Operator;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsViews.ProviderActivityTicketPage;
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
 * 机构工作台“活动与场次”及“活动报名单”（契约 contracts/openapi-provider-supply.yaml 1.0.0）：
 * 仅限本机构主办活动（organizer_id == token.organizationId）的维护与上下架，及本机构主办/承办活动的报名凭证查询。
 */
@RestController
public final class ProviderActivityController {

    private static final String ACTIVITIES = "/api/v1/provider/activities";
    private static final String ACTIVITY = ACTIVITIES + "/{activityId}";
    private static final String SESSION = ACTIVITY + "/sessions/{sessionId}";

    private final ActivityOpsService service;
    private final OpsActors actors;

    public ProviderActivityController(ActivityOpsService service, OpsActors actors) {
        this.service = service;
        this.actors = actors;
    }

    @GetMapping(ACTIVITIES)
    public OpsActivityPageView activities(
            Authentication authentication,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String cityCode,
            @RequestParam(required = false) String type,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        ProviderActor actor = actors.provider(authentication);
        return service.activitiesForOrganizer(actor.organizationId(), keyword, cityCode, type, status, page, size);
    }

    @PostMapping(ACTIVITIES)
    public ResponseEntity<OpsActivityView> create(Authentication authentication,
                                                  @RequestBody ActivityRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return ResponseEntity.status(201).body(service.createForOrganizer(actor.organizationId(), request.draft(),
                operator(actor)));
    }

    @GetMapping(ACTIVITY)
    public OpsActivityView activity(Authentication authentication, @PathVariable UUID activityId) {
        ProviderActor actor = actors.provider(authentication);
        return service.activityForOrganizer(actor.organizationId(), activityId);
    }

    @PutMapping(ACTIVITY)
    public OpsActivityView update(Authentication authentication, @PathVariable UUID activityId,
                                  @RequestBody ActivityRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.updateForOrganizer(actor.organizationId(), activityId, request.draft(), request.version(),
                operator(actor));
    }

    @DeleteMapping(ACTIVITY)
    public OpsActivityDeletedView delete(Authentication authentication, @PathVariable UUID activityId,
                                         @RequestParam Integer version) {
        ProviderActor actor = actors.provider(authentication);
        service.deleteForOrganizer(actor.organizationId(), activityId, version, operator(actor));
        return new OpsActivityDeletedView(activityId, true);
    }

    @PostMapping(ACTIVITY + "/publish")
    public OpsActivityView publish(Authentication authentication, @PathVariable UUID activityId,
                                   @RequestBody VersionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.publishForOrganizer(actor.organizationId(), activityId, request.version(), operator(actor));
    }

    @PostMapping(ACTIVITY + "/offline")
    public OpsActivityView offline(Authentication authentication, @PathVariable UUID activityId,
                                   @RequestBody VersionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.offlineForOrganizer(actor.organizationId(), activityId, request.version(), operator(actor));
    }

    @GetMapping(ACTIVITY + "/changes")
    public List<OpsChangeView> changes(Authentication authentication, @PathVariable UUID activityId) {
        ProviderActor actor = actors.provider(authentication);
        return service.changesForOrganizer(actor.organizationId(), activityId);
    }

    @PostMapping(ACTIVITY + "/sessions")
    public ResponseEntity<OpsActivityView> addSession(Authentication authentication, @PathVariable UUID activityId,
                                                      @RequestBody SessionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return ResponseEntity.status(201).body(service.addSessionForOrganizer(actor.organizationId(), activityId,
                request.draft(), operator(actor)));
    }

    @PutMapping(SESSION)
    public OpsActivityView updateSession(Authentication authentication, @PathVariable UUID activityId,
                                         @PathVariable UUID sessionId, @RequestBody SessionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.updateSessionForOrganizer(actor.organizationId(), activityId, sessionId, request.draft(),
                request.version(), operator(actor));
    }

    @DeleteMapping(SESSION)
    public OpsActivityView deleteSession(Authentication authentication, @PathVariable UUID activityId,
                                         @PathVariable UUID sessionId, @RequestParam Integer version) {
        ProviderActor actor = actors.provider(authentication);
        return service.deleteSessionForOrganizer(actor.organizationId(), activityId, sessionId, version,
                operator(actor));
    }

    @PostMapping(SESSION + "/stop-sale")
    public OpsActivityView stopSale(Authentication authentication, @PathVariable UUID activityId,
                                    @PathVariable UUID sessionId, @RequestBody VersionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.stopSaleForOrganizer(actor.organizationId(), activityId, sessionId, request.version(),
                operator(actor));
    }

    @PostMapping(SESSION + "/resume-sale")
    public OpsActivityView resumeSale(Authentication authentication, @PathVariable UUID activityId,
                                      @PathVariable UUID sessionId, @RequestBody VersionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.resumeSaleForOrganizer(actor.organizationId(), activityId, sessionId, request.version(),
                operator(actor));
    }

    @GetMapping("/api/v1/provider/activity-enrollments")
    public ProviderActivityTicketPage tickets(
            Authentication authentication,
            @RequestParam(required = false) UUID activityId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String keyword,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        ProviderActor actor = actors.provider(authentication);
        return service.organizerTickets(actor.organizationId(), activityId, status, keyword, page, size);
    }

    private static Operator operator(ProviderActor actor) {
        return new Operator(actor.accountId(), actor.displayName());
    }
}
