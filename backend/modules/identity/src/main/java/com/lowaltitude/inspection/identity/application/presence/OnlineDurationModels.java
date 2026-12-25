package com.lowaltitude.inspection.identity.application.presence;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * 在线时长采集与独立看板的数据模型与枚举（与契约 openapi-presence.yaml、openapi-ops-online-duration.yaml、
 * openapi-provider-online-duration.yaml 逐字段对应）。
 */
public final class OnlineDurationModels {

    public static final UUID ZERO_SCOPE_KEY = UUID.fromString("00000000-0000-0000-0000-000000000000");

    private OnlineDurationModels() {
    }

    public static UUID scopeKeyOf(UUID scopeOrganizationId) {
        return scopeOrganizationId == null ? ZERO_SCOPE_KEY : scopeOrganizationId;
    }

    public static String shortIdOf(UUID id) {
        String text = id.toString();
        return text.substring(text.length() - 4);
    }

    public enum DurationIdentityKind {
        CUSTOMER_PERSONAL,
        CUSTOMER_ENTERPRISE,
        ORG_STAFF,
        ORG_PILOT,
        PLATFORM_STAFF
    }

    public enum OpsPlatformStaffRole {
        PLATFORM_OPERATOR,
        PLATFORM_SUPPORT
    }

    public enum OpsPlatformStaffRoleFilter {
        ALL,
        PLATFORM_OPERATOR,
        PLATFORM_SUPPORT
    }

    public enum OpsPlatformStaffStatus {
        ACTIVE,
        DISABLED
    }

    public enum OpsPlatformStaffStatusFilter {
        ALL,
        ACTIVE,
        DISABLED
    }

    public enum PresenceTerminal {
        CUSTOMER_ANDROID,
        CUSTOMER_IOS,
        CUSTOMER_H5,
        ADMIN_WEB,
        PILOT_ANDROID,
        PILOT_IOS,
        PILOT_H5
    }

    public enum PresenceLeaveReason {
        FOREGROUND_LEAVE,
        IDLE_TIMEOUT,
        LOGOUT,
        IDENTITY_SWITCH
    }

    public enum DurationSort {
        PERIOD_DESC,
        PERIOD_ASC,
        TOTAL_DESC,
        TOTAL_ASC,
        LAST_ACTIVE_DESC
    }

    public enum OpsCustomerAccountStatus {
        ACTIVE,
        CLOSING,
        LOCKED,
        DISABLED,
        CLOSED
    }

    public enum OpsCustomerAccountFilterStatus {
        ALL,
        ACTIVE,
        CLOSING,
        CLOSED,
        ABNORMAL
    }

    public enum OpsOrgFilterStatus {
        ALL,
        ACTIVE,
        DISABLED
    }

    public enum OpsEnterpriseMemberFilterStatus {
        ALL,
        ACTIVE,
        ENDED,
        CLOSED
    }

    public enum TeamMemberKind {
        STAFF_ADMIN,
        STAFF_NORMAL,
        PILOT
    }

    public enum TeamMemberKindFilter {
        ALL,
        STAFF,
        PILOT
    }

    public enum TeamMemberStatus {
        ACTIVE,
        DISABLED,
        REMOVED
    }

    public enum TeamMemberStatusFilter {
        ALL,
        ACTIVE,
        DISABLED,
        REMOVED
    }

    public record PresenceHeartbeatResponse(
            boolean tracked,
            int nextHeartbeatSeconds,
            int idleTimeoutSeconds,
            OffsetDateTime serverTime
    ) {
    }

    public record OpsPersonalCustomerDuration(
            UUID userId,
            String shortId,
            String displayName,
            String loginName,
            String maskedPhone,
            OpsCustomerAccountStatus status,
            boolean online,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    public record OpsPersonalCustomerDurationPage(
            int page,
            int size,
            long total,
            boolean hasMore,
            List<OpsPersonalCustomerDuration> items
    ) {
    }

    public record OpsEnterpriseDuration(
            UUID enterpriseId,
            String enterpriseName,
            String maskedCreditCode,
            String cityName,
            String status,
            int activeMemberCount,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    public record OpsEnterpriseDurationPage(
            int page,
            int size,
            long total,
            boolean hasMore,
            List<OpsEnterpriseDuration> items
    ) {
    }

    public record OpsEnterpriseMemberDuration(
            UUID userId,
            String shortId,
            String displayName,
            String loginName,
            String maskedPhone,
            String memberRole,
            String memberStatus,
            OpsCustomerAccountStatus accountStatus,
            boolean online,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    public record OpsEnterpriseMemberDurationPage(
            UUID enterpriseId,
            String enterpriseName,
            int page,
            int size,
            long total,
            boolean hasMore,
            List<OpsEnterpriseMemberDuration> items
    ) {
    }

    public record OpsOrganizationDuration(
            UUID organizationId,
            String organizationCode,
            String organizationName,
            String cityName,
            String status,
            boolean hasPilotCapability,
            int staffCount,
            int pilotCount,
            long staffPeriodSeconds,
            long pilotPeriodSeconds,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    public record OpsOrganizationDurationPage(
            int page,
            int size,
            long total,
            boolean hasMore,
            List<OpsOrganizationDuration> items
    ) {
    }

    public record TeamMemberDuration(
            UUID userId,
            String shortId,
            String displayName,
            String loginLabel,
            String maskedPhone,
            TeamMemberKind memberKind,
            DurationIdentityKind identityKind,
            TeamMemberStatus memberStatus,
            boolean online,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    public record TeamMemberDurationPage(
            UUID organizationId,
            String organizationName,
            boolean hasPilotCapability,
            int page,
            int size,
            long total,
            boolean hasMore,
            List<TeamMemberDuration> items
    ) {
    }

    public record OpsPlatformStaffDuration(
            UUID userId,
            String shortId,
            String displayName,
            String loginName,
            String maskedPhone,
            List<OpsPlatformStaffRole> platformRoles,
            OpsPlatformStaffStatus status,
            boolean online,
            long periodSeconds,
            long totalSeconds,
            OffsetDateTime lastActiveAt
    ) {
    }

    public record OpsPlatformStaffDurationPage(
            int page,
            int size,
            long total,
            boolean hasMore,
            List<OpsPlatformStaffDuration> items
    ) {
    }

    public record SubjectDailyDuration(
            LocalDate date,
            int activeSeconds,
            int sessionCount,
            OffsetDateTime lastActiveAt
    ) {
    }

    public record SubjectDailyDurationPage(
            UUID userId,
            String displayName,
            DurationIdentityKind identityKind,
            UUID scopeOrganizationId,
            int page,
            int size,
            long total,
            boolean hasMore,
            List<SubjectDailyDuration> items
    ) {
    }

    public record SubjectSessionRecord(
            UUID sessionId,
            String terminal,
            String status,
            String endReason,
            OffsetDateTime startedAt,
            OffsetDateTime endedAt,
            int durationSeconds
    ) {
    }

    public record SubjectSessionPage(
            UUID userId,
            String displayName,
            DurationIdentityKind identityKind,
            UUID scopeOrganizationId,
            int page,
            int size,
            long total,
            boolean hasMore,
            List<SubjectSessionRecord> items
    ) {
    }
}
