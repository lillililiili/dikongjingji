package com.lowaltitude.inspection.identity.application.presence;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.identity.application.OnboardingPorts;
import com.lowaltitude.inspection.identity.application.ProviderStaffService;
import com.lowaltitude.inspection.identity.application.account.PhoneNumbers;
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
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.OrgNameRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.PlatformStaffRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.ProviderHeaderRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.SessionLogRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.TeamMemberRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.UserHeaderRow;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 运营端「在线时长看板」与商家/服务商工作台「团队在线时长」只读查询服务。
 */
public class OnlineDurationQueryService {

    public static final int MAX_PAGE_SIZE = 50;
    public static final int MAX_QUERY_LENGTH = 60;

    private final PresenceMapper mapper;
    private final OnboardingPorts.Cities cities;
    private final ProviderStaffService staffService;
    private final Clock clock;

    public OnlineDurationQueryService(
            PresenceMapper mapper,
            OnboardingPorts.Cities cities,
            ProviderStaffService staffService,
            Clock clock
    ) {
        this.mapper = mapper;
        this.cities = cities;
        this.staffService = staffService;
        this.clock = clock;
    }

    // ---- 平台运营端查询 ----

    @Transactional(readOnly = true)
    public OpsPersonalCustomerDurationPage listPersonalCustomers(
            LocalDate from,
            LocalDate to,
            String query,
            String statusCode,
            String sortCode,
            int page,
            int size
    ) {
        validateRangeAndPage(from, to, page, size);
        OpsCustomerAccountFilterStatus filterStatus = parseOrDefault(
                OpsCustomerAccountFilterStatus.class, statusCode, OpsCustomerAccountFilterStatus.ALL, "status");
        DurationSort sort = parseOrDefault(DurationSort.class, sortCode, DurationSort.PERIOD_DESC, "sort");
        ParsedQuery pq = ParsedQuery.parse(query);
        long total = mapper.countPersonalCustomers(
                filterStatus.name(), pq.phone(), pq.exactUserId(), pq.rawKeyword(), pq.keywordLike());
        if (total == 0) {
            return new OpsPersonalCustomerDurationPage(page, size, 0L, false, List.of());
        }
        List<OpsPersonalCustomerDuration> items = mapper.findPersonalCustomers(
                        from, to, activeCutoff(), filterStatus.name(),
                        pq.phone(), pq.exactUserId(), pq.rawKeyword(), pq.keywordLike(),
                        sort.name(), size, offset(page, size))
                .stream()
                .map(row -> new OpsPersonalCustomerDuration(
                        row.userId(),
                        OnlineDurationModels.shortIdOf(row.userId()),
                        row.displayName(),
                        maskLoginLabel(row.loginName(), row.status()),
                        "CLOSED".equals(row.status()) ? null : PhoneNumbers.mask(row.mobile()),
                        accountStatusOf(row.status(), row.closing()),
                        row.online(),
                        row.periodSeconds(),
                        row.totalSeconds(),
                        row.lastActiveAt()))
                .toList();
        return new OpsPersonalCustomerDurationPage(page, size, total, (long) page * size < total, items);
    }

    @Transactional(readOnly = true)
    public OpsEnterpriseDurationPage listEnterprises(
            LocalDate from,
            LocalDate to,
            String query,
            String statusCode,
            String sortCode,
            int page,
            int size
    ) {
        validateRangeAndPage(from, to, page, size);
        OpsOrgFilterStatus filterStatus = parseOrDefault(
                OpsOrgFilterStatus.class, statusCode, OpsOrgFilterStatus.ALL, "status");
        DurationSort sort = parseOrDefault(DurationSort.class, sortCode, DurationSort.PERIOD_DESC, "sort");
        ParsedOrgQuery pq = ParsedOrgQuery.parse(query);
        long total = mapper.countEnterprises(filterStatus.name(), pq.exactOrgId(), pq.rawKeyword(), pq.keywordLike());
        if (total == 0) {
            return new OpsEnterpriseDurationPage(page, size, 0L, false, List.of());
        }
        List<OpsEnterpriseDuration> items = mapper.findEnterprises(
                        from, to, filterStatus.name(), pq.exactOrgId(), pq.rawKeyword(), pq.keywordLike(),
                        sort.name(), size, offset(page, size))
                .stream()
                .map(row -> new OpsEnterpriseDuration(
                        row.enterpriseId(),
                        row.enterpriseName(),
                        maskCreditCode(row.creditCode()),
                        cityNameOf(row.cityCode()),
                        row.status(),
                        row.activeMemberCount(),
                        row.periodSeconds(),
                        row.totalSeconds(),
                        row.lastActiveAt()))
                .toList();
        return new OpsEnterpriseDurationPage(page, size, total, (long) page * size < total, items);
    }

    @Transactional(readOnly = true)
    public Optional<OpsEnterpriseMemberDurationPage> listEnterpriseMembers(
            UUID enterpriseId,
            LocalDate from,
            LocalDate to,
            String query,
            String memberStatusCode,
            String sortCode,
            int page,
            int size
    ) {
        validateRangeAndPage(from, to, page, size);
        if (enterpriseId == null) {
            return Optional.empty();
        }
        OrgNameRow header = mapper.findEnterpriseHeader(enterpriseId);
        if (header == null) {
            return Optional.empty();
        }
        OpsEnterpriseMemberFilterStatus filterStatus = parseOrDefault(
                OpsEnterpriseMemberFilterStatus.class, memberStatusCode, OpsEnterpriseMemberFilterStatus.ALL, "memberStatus");
        DurationSort sort = parseOrDefault(DurationSort.class, sortCode, DurationSort.PERIOD_DESC, "sort");
        ParsedQuery pq = ParsedQuery.parse(query);
        OffsetDateTime cutoff = activeCutoff();
        long total = mapper.countEnterpriseMembers(
                enterpriseId, from, to, cutoff, filterStatus.name(), pq.phone(), pq.exactUserId(), pq.rawKeyword(), pq.keywordLike());
        List<OpsEnterpriseMemberDuration> items = total == 0 ? List.of()
                : mapper.findEnterpriseMembers(
                                enterpriseId, from, to, cutoff, filterStatus.name(),
                                pq.phone(), pq.exactUserId(), pq.rawKeyword(), pq.keywordLike(), sort.name(), size, offset(page, size))
                        .stream()
                        .map(row -> new OpsEnterpriseMemberDuration(
                                row.userId(),
                                OnlineDurationModels.shortIdOf(row.userId()),
                                row.displayName(),
                                maskLoginLabel(row.loginName(), row.rawAccountStatus()),
                                "CLOSED".equals(row.rawAccountStatus()) ? null : PhoneNumbers.mask(row.mobile()),
                                row.memberRole(),
                                row.memberStatus(),
                                accountStatusOf(row.rawAccountStatus(), row.closing()),
                                row.online(),
                                row.periodSeconds(),
                                row.totalSeconds(),
                                row.lastActiveAt()))
                        .toList();
        return Optional.of(new OpsEnterpriseMemberDurationPage(
                header.id(), header.organizationName(), page, size, total, (long) page * size < total, items));
    }

    @Transactional(readOnly = true)
    public OpsOrganizationDurationPage listOrganizations(
            LocalDate from,
            LocalDate to,
            String query,
            String statusCode,
            String sortCode,
            int page,
            int size
    ) {
        validateRangeAndPage(from, to, page, size);
        OpsOrgFilterStatus filterStatus = parseOrDefault(
                OpsOrgFilterStatus.class, statusCode, OpsOrgFilterStatus.ALL, "status");
        DurationSort sort = parseOrDefault(DurationSort.class, sortCode, DurationSort.PERIOD_DESC, "sort");
        ParsedOrgQuery pq = ParsedOrgQuery.parse(query);
        long total = mapper.countProviderOrganizations(filterStatus.name(), pq.exactOrgId(), pq.rawKeyword(), pq.keywordLike());
        if (total == 0) {
            return new OpsOrganizationDurationPage(page, size, 0L, false, List.of());
        }
        List<OpsOrganizationDuration> items = mapper.findProviderOrganizations(
                        from, to, filterStatus.name(), pq.exactOrgId(), pq.rawKeyword(), pq.keywordLike(),
                        sort.name(), size, offset(page, size))
                .stream()
                .map(row -> new OpsOrganizationDuration(
                        row.organizationId(),
                        row.organizationCode(),
                        row.organizationName(),
                        cityNameOf(row.cityCode()),
                        row.status(),
                        row.hasPilotCapability(),
                        row.staffCount(),
                        row.pilotCount(),
                        row.staffPeriodSeconds(),
                        row.pilotPeriodSeconds(),
                        row.periodSeconds(),
                        row.totalSeconds(),
                        row.lastActiveAt()))
                .toList();
        return new OpsOrganizationDurationPage(page, size, total, (long) page * size < total, items);
    }

    @Transactional(readOnly = true)
    public Optional<TeamMemberDurationPage> listOpsOrganizationMembers(
            UUID organizationId,
            LocalDate from,
            LocalDate to,
            String query,
            String memberKindCode,
            String memberStatusCode,
            String sortCode,
            int page,
            int size
    ) {
        return queryTeamMembers(organizationId, from, to, query, memberKindCode, memberStatusCode, sortCode, page, size);
    }

    @Transactional(readOnly = true)
    public OpsPlatformStaffDurationPage listPlatformStaff(
            LocalDate from,
            LocalDate to,
            String query,
            String roleCode,
            String statusCode,
            String sortCode,
            int page,
            int size
    ) {
        validateRangeAndPage(from, to, page, size);
        OpsPlatformStaffRoleFilter roleFilter = parseOrDefault(
                OpsPlatformStaffRoleFilter.class, roleCode, OpsPlatformStaffRoleFilter.ALL, "role");
        OpsPlatformStaffStatusFilter filterStatus = parseOrDefault(
                OpsPlatformStaffStatusFilter.class, statusCode, OpsPlatformStaffStatusFilter.ALL, "status");
        DurationSort sort = parseOrDefault(DurationSort.class, sortCode, DurationSort.PERIOD_DESC, "sort");
        ParsedQuery pq = ParsedQuery.parse(query);
        long total = mapper.countPlatformStaff(
                roleFilter.name(), filterStatus.name(), pq.phone(), pq.exactUserId(), pq.rawKeyword(), pq.keywordLike());
        if (total == 0) {
            return new OpsPlatformStaffDurationPage(page, size, 0L, false, List.of());
        }
        OffsetDateTime cutoff = activeCutoff();
        List<OpsPlatformStaffDuration> items = mapper.findPlatformStaff(
                        from, to, cutoff, roleFilter.name(), filterStatus.name(),
                        pq.phone(), pq.exactUserId(), pq.rawKeyword(), pq.keywordLike(),
                        sort.name(), size, offset(page, size))
                .stream()
                .map(OnlineDurationQueryService::toPlatformStaffView)
                .toList();
        return new OpsPlatformStaffDurationPage(page, size, total, (long) page * size < total, items);
    }

    private static OpsPlatformStaffDuration toPlatformStaffView(PlatformStaffRow row) {
        List<OpsPlatformStaffRole> roles = new ArrayList<>(2);
        if (row.hasOperatorRole()) {
            roles.add(OpsPlatformStaffRole.PLATFORM_OPERATOR);
        }
        if (row.hasSupportRole()) {
            roles.add(OpsPlatformStaffRole.PLATFORM_SUPPORT);
        }
        OpsPlatformStaffStatus status = "ACTIVE".equals(row.status())
                ? OpsPlatformStaffStatus.ACTIVE
                : OpsPlatformStaffStatus.DISABLED;
        String maskedPhone = PhoneNumbers.isValid(row.mobile())
                ? PhoneNumbers.mask(row.mobile())
                : (PhoneNumbers.isValid(row.loginName()) ? PhoneNumbers.mask(row.loginName()) : null);
        return new OpsPlatformStaffDuration(
                row.userId(),
                OnlineDurationModels.shortIdOf(row.userId()),
                row.displayName(),
                maskLoginLabel(row.loginName(), row.status()),
                maskedPhone,
                List.copyOf(roles),
                status,
                row.online(),
                row.periodSeconds(),
                row.totalSeconds(),
                row.lastActiveAt());
    }

    @Transactional(readOnly = true)
    public Optional<SubjectDailyDurationPage> listOpsSubjectDaily(
            UUID userId,
            String identityKindCode,
            UUID scopeOrganizationId,
            LocalDate from,
            LocalDate to,
            int page,
            int size
    ) {
        validateRangeAndPage(from, to, page, size);
        DurationIdentityKind kind = parseRequired(DurationIdentityKind.class, identityKindCode, "identityKind");
        validateIdentityScope(kind, scopeOrganizationId);
        UserHeaderRow user = userId == null ? null : mapper.findUserHeader(userId);
        if (user == null) {
            return Optional.empty();
        }
        return Optional.of(querySubjectDaily(user, kind, scopeOrganizationId, from, to, page, size));
    }

    @Transactional(readOnly = true)
    public Optional<SubjectSessionPage> listOpsSubjectSessions(
            UUID userId,
            String identityKindCode,
            UUID scopeOrganizationId,
            LocalDate from,
            LocalDate to,
            int page,
            int size
    ) {
        validateRangeAndPage(from, to, page, size);
        DurationIdentityKind kind = parseRequired(DurationIdentityKind.class, identityKindCode, "identityKind");
        validateIdentityScope(kind, scopeOrganizationId);
        UserHeaderRow user = userId == null ? null : mapper.findUserHeader(userId);
        if (user == null) {
            return Optional.empty();
        }
        return Optional.of(querySubjectSessions(user, kind, scopeOrganizationId, from, to, page, size));
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordOpsView(UUID actorId, UUID targetUserId, UUID scopeOrganizationId) {
        mapper.insertViewAudit(actorId, targetUserId, scopeOrganizationId, UUID.randomUUID().toString(),
                OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC));
    }

    // ---- 商家 / 服务商工作台查询（仅本机构 PROVIDER_ADMIN） ----

    @Transactional(readOnly = true)
    public TeamMemberDurationPage listProviderTeamMembers(
            UUID organizationId,
            UUID actorId,
            LocalDate from,
            LocalDate to,
            String query,
            String memberKindCode,
            String memberStatusCode,
            String sortCode,
            int page,
            int size
    ) {
        staffService.requireActiveAdmin(organizationId, actorId, false);
        return queryTeamMembers(organizationId, from, to, query, memberKindCode, memberStatusCode, sortCode, page, size)
                .orElseThrow(() -> new IllegalStateException("organization header missing"));
    }

    @Transactional(readOnly = true)
    public Optional<SubjectDailyDurationPage> listProviderMemberDaily(
            UUID organizationId,
            UUID actorId,
            UUID targetUserId,
            String identityKindCode,
            LocalDate from,
            LocalDate to,
            int page,
            int size
    ) {
        validateRangeAndPage(from, to, page, size);
        staffService.requireActiveAdmin(organizationId, actorId, false);
        DurationIdentityKind resolvedKind = resolveProviderMemberKind(organizationId, targetUserId, identityKindCode);
        if (resolvedKind == null) {
            return Optional.empty();
        }
        UserHeaderRow user = mapper.findUserHeader(targetUserId);
        if (user == null) {
            return Optional.empty();
        }
        return Optional.of(querySubjectDaily(user, resolvedKind, organizationId, from, to, page, size));
    }

    @Transactional(readOnly = true)
    public Optional<SubjectSessionPage> listProviderMemberSessions(
            UUID organizationId,
            UUID actorId,
            UUID targetUserId,
            String identityKindCode,
            LocalDate from,
            LocalDate to,
            int page,
            int size
    ) {
        validateRangeAndPage(from, to, page, size);
        staffService.requireActiveAdmin(organizationId, actorId, false);
        DurationIdentityKind resolvedKind = resolveProviderMemberKind(organizationId, targetUserId, identityKindCode);
        if (resolvedKind == null) {
            return Optional.empty();
        }
        UserHeaderRow user = mapper.findUserHeader(targetUserId);
        if (user == null) {
            return Optional.empty();
        }
        return Optional.of(querySubjectSessions(user, resolvedKind, organizationId, from, to, page, size));
    }

    // ---- 共用内部查询 ----

    private Optional<TeamMemberDurationPage> queryTeamMembers(
            UUID organizationId,
            LocalDate from,
            LocalDate to,
            String query,
            String memberKindCode,
            String memberStatusCode,
            String sortCode,
            int page,
            int size
    ) {
        validateRangeAndPage(from, to, page, size);
        if (organizationId == null) {
            return Optional.empty();
        }
        ProviderHeaderRow header = mapper.findProviderHeader(organizationId);
        if (header == null) {
            return Optional.empty();
        }
        TeamMemberKindFilter kindFilter = parseOrDefault(
                TeamMemberKindFilter.class, memberKindCode, TeamMemberKindFilter.ALL, "memberKind");
        TeamMemberStatusFilter statusFilter = parseOrDefault(
                TeamMemberStatusFilter.class, memberStatusCode, TeamMemberStatusFilter.ALL, "memberStatus");
        DurationSort sort = parseOrDefault(DurationSort.class, sortCode, DurationSort.PERIOD_DESC, "sort");
        ParsedQuery pq = ParsedQuery.parse(query);
        OffsetDateTime cutoff = activeCutoff();
        long total = mapper.countTeamMembers(
                organizationId, from, to, cutoff, kindFilter.name(), statusFilter.name(),
                pq.phone(), pq.exactUserId(), pq.rawKeyword(), pq.keywordLike());
        List<TeamMemberDuration> items = total == 0 ? List.of()
                : mapper.findTeamMembers(
                                organizationId, from, to, cutoff, kindFilter.name(), statusFilter.name(),
                                pq.phone(), pq.exactUserId(), pq.rawKeyword(), pq.keywordLike(), sort.name(), size, offset(page, size))
                        .stream()
                        .map(OnlineDurationQueryService::toTeamMemberView)
                        .toList();
        return Optional.of(new TeamMemberDurationPage(
                header.id(), header.organizationName(), header.hasPilotCapability(),
                page, size, total, (long) page * size < total, items));
    }

    private SubjectDailyDurationPage querySubjectDaily(
            UserHeaderRow user,
            DurationIdentityKind kind,
            UUID scopeOrganizationId,
            LocalDate from,
            LocalDate to,
            int page,
            int size
    ) {
        UUID scopeKey = OnlineDurationModels.scopeKeyOf(scopeOrganizationId);
        long total = mapper.countSubjectDaily(user.id(), kind.name(), scopeKey, from, to);
        List<SubjectDailyDuration> items = total == 0 ? List.of()
                : mapper.findSubjectDaily(user.id(), kind.name(), scopeKey, from, to, size, offset(page, size))
                        .stream()
                        .map(r -> new SubjectDailyDuration(r.statDate(), r.activeSeconds(), r.sessionCount(), r.lastActiveAt()))
                        .toList();
        return new SubjectDailyDurationPage(
                user.id(), formatHeaderDisplayName(user), kind, scopeOrganizationId, page, size, total, (long) page * size < total, items);
    }

    private SubjectSessionPage querySubjectSessions(
            UserHeaderRow user,
            DurationIdentityKind kind,
            UUID scopeOrganizationId,
            LocalDate from,
            LocalDate to,
            int page,
            int size
    ) {
        UUID scopeKey = OnlineDurationModels.scopeKeyOf(scopeOrganizationId);
        OffsetDateTime rangeStart = OffsetDateTime.ofInstant(PresenceIntervalUnion.beijingDayStart(from), ZoneOffset.UTC);
        OffsetDateTime rangeEnd = OffsetDateTime.ofInstant(PresenceIntervalUnion.beijingDayEnd(to), ZoneOffset.UTC);
        OffsetDateTime cutoff = activeCutoff();
        long total = mapper.countSubjectSessions(user.id(), kind.name(), scopeKey, rangeStart, rangeEnd);
        List<SubjectSessionRecord> items = total == 0 ? List.of()
                : mapper.findSubjectSessions(user.id(), kind.name(), scopeKey, rangeStart, rangeEnd, size, offset(page, size))
                        .stream()
                        .map(row -> toSessionRecord(row, cutoff))
                        .toList();
        return new SubjectSessionPage(
                user.id(), formatHeaderDisplayName(user), kind, scopeOrganizationId, page, size, total, (long) page * size < total, items);
    }

    private static String formatHeaderDisplayName(UserHeaderRow user) {
        if ("CLOSED".equals(user.status())) {
            return user.displayName() + " (#" + OnlineDurationModels.shortIdOf(user.id()) + ")";
        }
        return user.displayName();
    }

    private static SubjectSessionRecord toSessionRecord(SessionLogRow row, OffsetDateTime cutoff) {
        // 若后台巡检器尚未扫到刚过期的 OPEN 会话，读取视图也按已超时展示，避免前端误显示“在线中”
        boolean expiredOpen = "OPEN".equals(row.status()) && row.lastSignalAt().isBefore(cutoff);
        String effectiveStatus = expiredOpen ? "CLOSED" : row.status();
        String effectiveReason = expiredOpen ? "HEARTBEAT_EXPIRED" : row.endReason();
        return new SubjectSessionRecord(
                row.id(),
                row.terminal(),
                effectiveStatus,
                effectiveReason,
                row.startedAt(),
                row.endedAt(),
                row.durationSeconds());
    }

    private DurationIdentityKind resolveProviderMemberKind(UUID organizationId, UUID targetUserId, String requestedKind) {
        if (targetUserId == null) {
            return null;
        }
        String actual = mapper.findProviderMemberIdentityKind(organizationId, targetUserId);
        if (actual == null) {
            return null;
        }
        if (requestedKind != null && !requestedKind.isBlank()) {
            DurationIdentityKind wanted = parseRequired(DurationIdentityKind.class, requestedKind, "identityKind");
            if (wanted != DurationIdentityKind.ORG_STAFF && wanted != DurationIdentityKind.ORG_PILOT) {
                throw new IllegalArgumentException("identityKind is not allowed for workbench");
            }
            if (!wanted.name().equals(actual)) {
                return null;
            }
        }
        return DurationIdentityKind.valueOf(actual);
    }

    private static TeamMemberDuration toTeamMemberView(TeamMemberRow row) {
        String loginLabel;
        if ("REMOVED".equals(row.memberStatus()) || row.loginName().startsWith("removed:")) {
            loginLabel = "—";
        } else if (PhoneNumbers.isValid(row.loginName())) {
            loginLabel = PhoneNumbers.mask(row.loginName());
        } else {
            loginLabel = row.loginName();
        }
        String maskedPhone = PhoneNumbers.isValid(row.mobile())
                ? PhoneNumbers.mask(row.mobile())
                : (PhoneNumbers.isValid(row.loginName()) ? PhoneNumbers.mask(row.loginName()) : null);
        return new TeamMemberDuration(
                row.userId(),
                OnlineDurationModels.shortIdOf(row.userId()),
                row.displayName(),
                loginLabel,
                maskedPhone,
                TeamMemberKind.valueOf(row.memberKind()),
                DurationIdentityKind.valueOf(row.identityKind()),
                TeamMemberStatus.valueOf(row.memberStatus()),
                row.online(),
                row.periodSeconds(),
                row.totalSeconds(),
                row.lastActiveAt());
    }

    private static OpsCustomerAccountStatus accountStatusOf(String rawStatus, boolean closing) {
        if ("ACTIVE".equals(rawStatus) && closing) {
            return OpsCustomerAccountStatus.CLOSING;
        }
        return OpsCustomerAccountStatus.valueOf(rawStatus);
    }

    private static String maskLoginLabel(String loginName, String rawStatus) {
        if ("CLOSED".equals(rawStatus) || loginName == null || loginName.startsWith("closed-")) {
            return "—";
        }
        return PhoneNumbers.isValid(loginName) ? PhoneNumbers.mask(loginName) : loginName;
    }

    private static String maskCreditCode(String creditCode) {
        if (creditCode == null || creditCode.length() != 18) {
            return creditCode;
        }
        return creditCode.substring(0, 4) + "************" + creditCode.substring(16);
    }

    private String cityNameOf(String cityCode) {
        return cityCode == null ? null : cities.cityName(cityCode).orElse(cityCode);
    }

    private static void validateRangeAndPage(LocalDate from, LocalDate to, int page, int size) {
        if (from == null || to == null || to.isBefore(from)) {
            throw new IllegalArgumentException("date range is invalid");
        }
        if (ChronoUnit.DAYS.between(from, to) > 3660) {
            throw new IllegalArgumentException("date range cannot exceed 10 years");
        }
        if (page < 1 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("pagination is invalid");
        }
    }

    private static void validateIdentityScope(DurationIdentityKind kind, UUID scopeOrganizationId) {
        if (kind == DurationIdentityKind.CUSTOMER_PERSONAL || kind == DurationIdentityKind.PLATFORM_STAFF) {
            if (scopeOrganizationId != null) {
                throw new IllegalArgumentException(kind.name() + " cannot take scopeOrganizationId");
            }
        } else if (scopeOrganizationId == null) {
            throw new IllegalArgumentException(kind.name() + " requires scopeOrganizationId");
        }
    }

    private static int offset(int page, int size) {
        return Math.multiplyExact(page - 1, size);
    }

    private OffsetDateTime activeCutoff() {
        Instant cutoff = clock.instant().truncatedTo(ChronoUnit.SECONDS)
                .minusSeconds(PresenceService.STALE_THRESHOLD_SECONDS);
        return OffsetDateTime.ofInstant(cutoff, ZoneOffset.UTC);
    }

    private static <E extends Enum<E>> E parseOrDefault(Class<E> type, String raw, E defaultValue, String field) {
        if (raw == null || raw.isBlank()) {
            return defaultValue;
        }
        return parseRequired(type, raw, field);
    }

    private static <E extends Enum<E>> E parseRequired(Class<E> type, String raw, String field) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException(field + " is required");
        }
        try {
            return Enum.valueOf(type, raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException invalid) {
            throw new IllegalArgumentException(field + " is invalid", invalid);
        }
    }

    static String escapeLike(String value) {
        return value.replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_");
    }

    record ParsedQuery(String phone, UUID exactUserId, String rawKeyword, String keywordLike) {
        static ParsedQuery parse(String raw) {
            if (raw == null || raw.isBlank()) {
                return new ParsedQuery(null, null, null, null);
            }
            String text = raw.strip();
            if (text.codePointCount(0, text.length()) > MAX_QUERY_LENGTH) {
                throw new IllegalArgumentException("query is too long");
            }
            String strippedHash = text.startsWith("#") && text.length() == 5 ? text.substring(1) : text;
            if (PhoneNumbers.isValid(text)) {
                return new ParsedQuery(text, null, null, null);
            }
            if (text.length() == 36) {
                try {
                    return new ParsedQuery(null, UUID.fromString(text), null, null);
                } catch (IllegalArgumentException ignored) {
                    // 按普通关键词查找
                }
            }
            return new ParsedQuery(null, null, strippedHash, "%" + escapeLike(strippedHash) + "%");
        }
    }

    record ParsedOrgQuery(UUID exactOrgId, String rawKeyword, String keywordLike) {
        static ParsedOrgQuery parse(String raw) {
            if (raw == null || raw.isBlank()) {
                return new ParsedOrgQuery(null, null, null);
            }
            String text = raw.strip();
            if (text.codePointCount(0, text.length()) > MAX_QUERY_LENGTH) {
                throw new IllegalArgumentException("query is too long");
            }
            if (text.length() == 36) {
                try {
                    return new ParsedOrgQuery(UUID.fromString(text), null, null);
                } catch (IllegalArgumentException ignored) {
                    // 按普通关键词查找
                }
            }
            return new ParsedOrgQuery(null, text, "%" + escapeLike(text) + "%");
        }
    }
}
