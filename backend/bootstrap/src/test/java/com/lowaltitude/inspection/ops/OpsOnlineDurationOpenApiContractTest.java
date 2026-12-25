package com.lowaltitude.inspection.ops;

import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.DurationIdentityKind;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.DurationSort;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsCustomerAccountFilterStatus;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsCustomerAccountStatus;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsEnterpriseDuration;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsEnterpriseDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsEnterpriseMemberDuration;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsEnterpriseMemberDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsEnterpriseMemberFilterStatus;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsOrgFilterStatus;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsOrganizationDuration;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsOrganizationDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsPersonalCustomerDuration;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsPersonalCustomerDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsPlatformStaffDuration;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsPlatformStaffDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsPlatformStaffRole;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsPlatformStaffRoleFilter;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsPlatformStaffStatus;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.OpsPlatformStaffStatusFilter;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.SubjectDailyDuration;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.SubjectDailyDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.SubjectSessionPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.SubjectSessionRecord;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.TeamMemberDuration;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.TeamMemberDurationPage;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.TeamMemberKind;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.TeamMemberKindFilter;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.TeamMemberStatus;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.TeamMemberStatusFilter;
import org.junit.jupiter.api.Test;

/**
 * 运营端「在线时长看板」OpenAPI 契约（contracts/openapi-ops-online-duration.yaml 1.1.0）与控制器逐项核对。
 */
class OpsOnlineDurationOpenApiContractTest {

    private final OpsContractChecker checker = new OpsContractChecker(
            "openapi-ops-online-duration.yaml",
            OpsOnlineDurationController.class)
            .response("OpsPersonalCustomerDuration", OpsPersonalCustomerDuration.class)
            .response("OpsPersonalCustomerDurationPage", OpsPersonalCustomerDurationPage.class)
            .response("OpsEnterpriseDuration", OpsEnterpriseDuration.class)
            .response("OpsEnterpriseDurationPage", OpsEnterpriseDurationPage.class)
            .response("OpsEnterpriseMemberDuration", OpsEnterpriseMemberDuration.class)
            .response("OpsEnterpriseMemberDurationPage", OpsEnterpriseMemberDurationPage.class)
            .response("OpsOrganizationDuration", OpsOrganizationDuration.class)
            .response("OpsOrganizationDurationPage", OpsOrganizationDurationPage.class)
            .response("TeamMemberDuration", TeamMemberDuration.class)
            .response("TeamMemberDurationPage", TeamMemberDurationPage.class)
            .response("OpsPlatformStaffDuration", OpsPlatformStaffDuration.class)
            .response("OpsPlatformStaffDurationPage", OpsPlatformStaffDurationPage.class)
            .response("SubjectDailyDuration", SubjectDailyDuration.class)
            .response("SubjectDailyDurationPage", SubjectDailyDurationPage.class)
            .response("SubjectSessionRecord", SubjectSessionRecord.class)
            .response("SubjectSessionPage", SubjectSessionPage.class)
            .enumeration("DurationSort", DurationSort.class)
            .enumeration("DurationIdentityKind", DurationIdentityKind.class)
            .enumeration("OpsCustomerAccountStatus", OpsCustomerAccountStatus.class)
            .enumeration("OpsCustomerAccountFilterStatus", OpsCustomerAccountFilterStatus.class)
            .enumeration("OpsOrgFilterStatus", OpsOrgFilterStatus.class)
            .enumeration("OpsEnterpriseMemberFilterStatus", OpsEnterpriseMemberFilterStatus.class)
            .enumeration("TeamMemberKind", TeamMemberKind.class)
            .enumeration("TeamMemberKindFilter", TeamMemberKindFilter.class)
            .enumeration("TeamMemberStatus", TeamMemberStatus.class)
            .enumeration("TeamMemberStatusFilter", TeamMemberStatusFilter.class)
            .enumeration("OpsPlatformStaffRole", OpsPlatformStaffRole.class)
            .enumeration("OpsPlatformStaffRoleFilter", OpsPlatformStaffRoleFilter.class)
            .enumeration("OpsPlatformStaffStatus", OpsPlatformStaffStatus.class)
            .enumeration("OpsPlatformStaffStatusFilter", OpsPlatformStaffStatusFilter.class)
            .other("ApiError", "OpsOnlineDurationErrorCode");

    @Test
    void contractMatchesControllerAndErrors() {
        checker.verifyAll("1.1.0");
        checker.verifyOpsErrors("OpsOnlineDurationErrorCode", OpsOnlineDurationController.DurationLookupError.values());
    }
}
