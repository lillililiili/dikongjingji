package com.lowaltitude.inspection.ops;

import java.time.LocalDate;
import java.util.UUID;

import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsEnterpriseDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsEnterpriseMemberDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsOrganizationDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsPersonalCustomerDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsPlatformStaffDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.SubjectDailyDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.SubjectSessionPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.TeamMemberDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationQueryService;
import com.lowaltitude.inspection.ops.common.OpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Web 运营端「在线时长看板」控制器（契约 contracts/openapi-ops-online-duration.yaml 1.0.0）。
 * 仅允许平台运营（PLATFORM_OPERATOR）访问，平台客服（PLATFORM_SUPPORT）返回 403 COMMON_FORBIDDEN。
 */
@RestController
public final class OpsOnlineDurationController {

    private static final String BASE = "/api/v1/ops/online-duration";

    private final OnlineDurationQueryService queryService;
    private final OpsActors actors;

    public OpsOnlineDurationController(OnlineDurationQueryService queryService, OpsActors actors) {
        this.queryService = queryService;
        this.actors = actors;
    }

    @GetMapping(BASE + "/personal-customers")
    public OpsPersonalCustomerDurationPage listPersonalCustomers(
            Authentication authentication,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        actors.operator(authentication);
        return queryService.listPersonalCustomers(from, to, q, status, sort, page, size);
    }

    @GetMapping(BASE + "/enterprises")
    public OpsEnterpriseDurationPage listEnterprises(
            Authentication authentication,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        actors.operator(authentication);
        return queryService.listEnterprises(from, to, q, status, sort, page, size);
    }

    @GetMapping(BASE + "/enterprises/{enterpriseId}/members")
    public OpsEnterpriseMemberDurationPage listEnterpriseMembers(
            Authentication authentication,
            @PathVariable UUID enterpriseId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String memberStatus,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        actors.operator(authentication);
        return queryService.listEnterpriseMembers(enterpriseId, from, to, q, memberStatus, sort, page, size)
                .orElseThrow(() -> new OpsException(DurationLookupError.NOT_FOUND));
    }

    @GetMapping(BASE + "/organizations")
    public OpsOrganizationDurationPage listOrganizations(
            Authentication authentication,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        actors.operator(authentication);
        return queryService.listOrganizations(from, to, q, status, sort, page, size);
    }

    @GetMapping(BASE + "/organizations/{organizationId}/members")
    public TeamMemberDurationPage listOrganizationMembers(
            Authentication authentication,
            @PathVariable UUID organizationId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String memberKind,
            @RequestParam(required = false) String memberStatus,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        actors.operator(authentication);
        return queryService.listOpsOrganizationMembers(
                        organizationId, from, to, q, memberKind, memberStatus, sort, page, size)
                .orElseThrow(() -> new OpsException(DurationLookupError.NOT_FOUND));
    }

    @GetMapping(BASE + "/platform-staff")
    public OpsPlatformStaffDurationPage listPlatformStaff(
            Authentication authentication,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        actors.operator(authentication);
        return queryService.listPlatformStaff(from, to, q, role, status, sort, page, size);
    }

    @GetMapping(BASE + "/subjects/{userId}/daily")
    public SubjectDailyDurationPage listSubjectDaily(
            Authentication authentication,
            @PathVariable UUID userId,
            @RequestParam String identityKind,
            @RequestParam(required = false) UUID scopeOrganizationId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        OpsActor actor = actors.operator(authentication);
        SubjectDailyDurationPage result = queryService.listOpsSubjectDaily(
                        userId, identityKind, scopeOrganizationId, from, to, page, size)
                .orElseThrow(() -> new OpsException(DurationLookupError.NOT_FOUND));
        queryService.recordOpsView(actor.accountId(), userId, scopeOrganizationId);
        return result;
    }

    @GetMapping(BASE + "/subjects/{userId}/sessions")
    public SubjectSessionPage listSubjectSessions(
            Authentication authentication,
            @PathVariable UUID userId,
            @RequestParam String identityKind,
            @RequestParam(required = false) UUID scopeOrganizationId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        OpsActor actor = actors.operator(authentication);
        SubjectSessionPage result = queryService.listOpsSubjectSessions(
                        userId, identityKind, scopeOrganizationId, from, to, page, size)
                .orElseThrow(() -> new OpsException(DurationLookupError.NOT_FOUND));
        queryService.recordOpsView(actor.accountId(), userId, scopeOrganizationId);
        return result;
    }

    public enum DurationLookupError implements OpsError {
        NOT_FOUND;

        @Override
        public int httpStatus() {
            return 404;
        }

        @Override
        public String code() {
            return "COMMON_NOT_FOUND";
        }

        @Override
        public String message() {
            return "目标账号或机构不存在";
        }
    }
}
