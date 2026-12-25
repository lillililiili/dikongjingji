package com.lowaltitude.inspection.identity.application.presence;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.DurationIdentityKind;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.PresenceHeartbeatResponse;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.PresenceLeaveReason;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationModels.PresenceTerminal;
import com.lowaltitude.inspection.identity.application.presence.PresenceIntervalUnion.DailySummary;
import com.lowaltitude.inspection.identity.application.presence.PresenceIntervalUnion.TimeRange;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.IntervalRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.OpenSessionRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.SubjectContextRow;
import org.springframework.transaction.annotation.Transactional;

/**
 * 客户端前台活跃时长采集、5 分钟无操作缓冲结算、跨端同身份时间轴去重与异常断连回收服务。
 */
public class PresenceService {

    public static final int HEARTBEAT_INTERVAL_SECONDS = 30;
    public static final int IDLE_TIMEOUT_SECONDS = 300;
    public static final int STALE_THRESHOLD_SECONDS = 75;
    public static final int PREVIOUS_LEAVE_GRACE_SECONDS = 45;
    static final Pattern INSTANCE_ID_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{8,64}$");

    private final PresenceMapper mapper;
    private final Clock clock;

    public PresenceService(PresenceMapper mapper, Clock clock) {
        this.mapper = mapper;
        this.clock = clock;
    }

    public record TargetBucket(DurationIdentityKind identityKind, UUID scopeOrganizationId) {
        public UUID scopeKey() {
            return OnlineDurationModels.scopeKeyOf(scopeOrganizationId);
        }
    }

    @Transactional
    public PresenceHeartbeatResponse heartbeat(
            UUID userId,
            UUID loginSessionId,
            UUID tokenEnterpriseId,
            String rawClientInstanceId,
            String rawTerminal,
            Integer idleSeconds,
            Boolean mediaPlaying,
            OffsetDateTime previousLeaveAt
    ) {
        if (userId == null) {
            throw new IllegalArgumentException("userId is required");
        }
        String clientInstanceId = requireInstanceId(rawClientInstanceId);
        PresenceTerminal terminal = parseEnum(PresenceTerminal.class, rawTerminal, "terminal");
        if (idleSeconds == null || idleSeconds < 0 || idleSeconds > IDLE_TIMEOUT_SECONDS || mediaPlaying == null) {
            throw new IllegalArgumentException("idleSeconds or mediaPlaying is invalid");
        }

        Instant nowInstant = nowSecond();
        OffsetDateTime now = OffsetDateTime.ofInstant(nowInstant, ZoneOffset.UTC);

        mapper.lockUserPresence(userId);
        SubjectContextRow ctx = mapper.findSubjectContext(userId);
        List<TargetBucket> targets = resolveTargets(ctx, terminal, tokenEnterpriseId);
        if (targets.isEmpty()) {
            // 平台运营 / 平台客服或已停用账号不纳入采集；若此前残留 OPEN 会话顺手关闭
            closeOpenList(mapper.findOpenSessionsByInstance(userId, clientInstanceId), nowInstant, now, "SESSION_REVOKED");
            return new PresenceHeartbeatResponse(false, HEARTBEAT_INTERVAL_SECONDS, IDLE_TIMEOUT_SECONDS, now);
        }

        List<OpenSessionRow> existingOpen = mapper.findOpenSessionsByInstance(userId, clientInstanceId);

        // 1. 移动端锁屏瞬间未送达离开请求时，在受控心跳窗口内补结算上一场结束秒并开启新场次
        if (previousLeaveAt != null && !existingOpen.isEmpty()) {
            Instant prevInstant = previousLeaveAt.toInstant().truncatedTo(ChronoUnit.SECONDS);
            boolean closedAny = false;
            for (OpenSessionRow open : existingOpen) {
                Instant lastSignal = open.lastSignalAt().toInstant();
                if (!prevInstant.isBefore(lastSignal)
                        && !prevInstant.isAfter(nowInstant)
                        && !prevInstant.isAfter(lastSignal.plusSeconds(PREVIOUS_LEAVE_GRACE_SECONDS))) {
                    closeSingleSession(open, OffsetDateTime.ofInstant(prevInstant, ZoneOffset.UTC), "FOREGROUND_LEAVE", now);
                    closedAny = true;
                } else if (Duration.between(lastSignal, nowInstant).getSeconds() > STALE_THRESHOLD_SECONDS) {
                    closeSingleSession(open, open.endedAt(), "HEARTBEAT_EXPIRED", now);
                    closedAny = true;
                }
            }
            if (closedAny) {
                existingOpen = mapper.findOpenSessionsByInstance(userId, clientInstanceId);
            }
        }

        Map<String, OpenSessionRow> openByBucket = new LinkedHashMap<>();
        for (OpenSessionRow open : existingOpen) {
            String key = bucketKey(open.identityKind(), open.scopeKey());
            boolean stillMatched = targets.stream()
                    .anyMatch(t -> bucketKey(t.identityKind().name(), t.scopeKey()).equals(key));
            if (!stillMatched) {
                // 身份已切换或退出了原采购企业：立即结束旧身份会话（含多实例轻微时钟偏差保护）
                OffsetDateTime endAt = withinGrace(open.lastSignalAt().toInstant(), nowInstant)
                        ? (nowInstant.isBefore(open.endedAt().toInstant()) ? open.endedAt() : now)
                        : open.endedAt();
                closeSingleSession(open, endAt, "IDENTITY_SWITCH", now);
            } else if (!withinGrace(open.lastSignalAt().toInstant(), nowInstant)) {
                // 心跳中断已超阈值：按最后一次心跳时刻归档旧会话，不把断网空窗算入时长
                closeSingleSession(open, open.endedAt(), "HEARTBEAT_EXPIRED", now);
            } else {
                openByBucket.put(key, open);
            }
        }

        // 2. 开启或推进当前有效身份桶的会话
        for (TargetBucket target : targets) {
            String key = bucketKey(target.identityKind().name(), target.scopeKey());
            OpenSessionRow open = openByBucket.get(key);
            if (open == null) {
                mapper.insertOpenSession(
                        userId,
                        target.identityKind().name(),
                        target.scopeOrganizationId(),
                        terminal.name(),
                        clientInstanceId,
                        loginSessionId,
                        now);
                recomputeDailyAndTotal(userId, target, nowInstant, nowInstant, now);
            } else {
                Instant previousEnd = open.endedAt().toInstant();
                OffsetDateTime effectiveAt = nowInstant.isBefore(previousEnd) ? open.endedAt() : now;
                mapper.extendOpenSession(open.id(), effectiveAt);
                recomputeDailyAndTotal(userId, target, previousEnd, effectiveAt.toInstant(), now);
            }
        }

        return new PresenceHeartbeatResponse(true, HEARTBEAT_INTERVAL_SECONDS, IDLE_TIMEOUT_SECONDS, now);
    }

    @Transactional
    public void leave(UUID userId, String rawClientInstanceId, String rawTerminal, String rawReason) {
        if (userId == null) {
            throw new IllegalArgumentException("userId is required");
        }
        String clientInstanceId = requireInstanceId(rawClientInstanceId);
        parseEnum(PresenceTerminal.class, rawTerminal, "terminal");
        PresenceLeaveReason reason = parseEnum(PresenceLeaveReason.class, rawReason, "reason");

        Instant nowInstant = nowSecond();
        OffsetDateTime now = OffsetDateTime.ofInstant(nowInstant, ZoneOffset.UTC);

        mapper.lockUserPresence(userId);
        List<OpenSessionRow> existingOpen = mapper.findOpenSessionsByInstance(userId, clientInstanceId);
        closeOpenList(existingOpen, nowInstant, now, reason.name());
    }

    /** 账号退出登录、远程踢下线、停用、改密或注销匿名化时联动关闭活跃在线流水。 */
    @Transactional
    public void closeSessionsOnRevoke(UUID userId, UUID loginSessionId) {
        if (userId == null) {
            return;
        }
        Instant nowInstant = nowSecond();
        OffsetDateTime now = OffsetDateTime.ofInstant(nowInstant, ZoneOffset.UTC);
        mapper.lockUserPresence(userId);
        List<OpenSessionRow> openSessions = mapper.findOpenSessionsByLogin(userId, loginSessionId);
        closeOpenList(openSessions, nowInstant, now, loginSessionId != null ? "LOGOUT" : "SESSION_REVOKED");
    }

    /** 定时巡检：将超过 75 秒未收到心跳的异常断连会话按最后一次心跳时刻截断关闭。 */
    @Transactional
    public int reapExpiredSessions() {
        Instant nowInstant = nowSecond();
        OffsetDateTime now = OffsetDateTime.ofInstant(nowInstant, ZoneOffset.UTC);
        OffsetDateTime expiredBefore = OffsetDateTime.ofInstant(
                nowInstant.minusSeconds(STALE_THRESHOLD_SECONDS), ZoneOffset.UTC);
        return mapper.closeExpiredOpenSessions(expiredBefore, now);
    }

    private void closeOpenList(List<OpenSessionRow> openSessions, Instant nowInstant, OffsetDateTime now, String endReason) {
        for (OpenSessionRow open : openSessions) {
            OffsetDateTime effectiveEnd = withinGrace(open.lastSignalAt().toInstant(), nowInstant)
                    ? (nowInstant.isBefore(open.endedAt().toInstant()) ? open.endedAt() : now)
                    : open.endedAt();
            closeSingleSession(open, effectiveEnd, endReason, now);
        }
    }

    private void closeSingleSession(OpenSessionRow open, OffsetDateTime endedAt, String endReason, OffsetDateTime updatedAt) {
        Instant oldEnded = open.endedAt().toInstant();
        if (mapper.closeSession(open.id(), endedAt, endReason, updatedAt) == 1) {
            TargetBucket target = new TargetBucket(
                    DurationIdentityKind.valueOf(open.identityKind()),
                    open.scopeOrganizationId());
            recomputeDailyAndTotal(open.userId(), target, oldEnded, endedAt.toInstant(), updatedAt);
        }
    }

    private void recomputeDailyAndTotal(
            UUID userId,
            TargetBucket target,
            Instant fromInstant,
            Instant toInstant,
            OffsetDateTime updatedAt
    ) {
        UUID scopeKey = target.scopeKey();
        String kind = target.identityKind().name();
        List<LocalDate> affectedDates = PresenceIntervalUnion.beijingDatesBetween(fromInstant, toInstant);
        long totalDelta = 0L;
        Instant latestActive = toInstant.isAfter(fromInstant) ? toInstant : fromInstant;

        for (LocalDate statDate : affectedDates) {
            Instant dayStart = PresenceIntervalUnion.beijingDayStart(statDate);
            Instant dayEnd = PresenceIntervalUnion.beijingDayEnd(statDate);
            List<IntervalRow> rawRows = mapper.findIntervalsOverlappingDay(
                    userId,
                    kind,
                    scopeKey,
                    OffsetDateTime.ofInstant(dayStart, ZoneOffset.UTC),
                    OffsetDateTime.ofInstant(dayEnd, ZoneOffset.UTC));
            List<TimeRange> ranges = rawRows.stream()
                    .map(r -> new TimeRange(r.startedAt().toInstant(), r.endedAt().toInstant()))
                    .toList();
            DailySummary summary = PresenceIntervalUnion.summarizeDay(statDate, ranges);
            Integer previousObj = mapper.findDailyActiveSeconds(userId, kind, scopeKey, statDate);
            int previousSeconds = previousObj == null ? 0 : previousObj;
            OffsetDateTime dayLastActive = OffsetDateTime.ofInstant(
                    summary.lastActiveAt() == null ? latestActive : summary.lastActiveAt(),
                    ZoneOffset.UTC);
            mapper.upsertDaily(
                    userId,
                    kind,
                    target.scopeOrganizationId(),
                    scopeKey,
                    statDate,
                    summary.activeSeconds(),
                    summary.sessionCount(),
                    dayLastActive,
                    updatedAt);
            totalDelta += (long) summary.activeSeconds() - previousSeconds;
            if (summary.lastActiveAt() != null && summary.lastActiveAt().isAfter(latestActive)) {
                latestActive = summary.lastActiveAt();
            }
        }

        mapper.upsertTotalDelta(
                userId,
                kind,
                target.scopeOrganizationId(),
                scopeKey,
                totalDelta,
                OffsetDateTime.ofInstant(latestActive, ZoneOffset.UTC),
                updatedAt);
    }

    private List<TargetBucket> resolveTargets(SubjectContextRow ctx, PresenceTerminal terminal, UUID tokenEnterpriseId) {
        if (ctx == null || !"ACTIVE".equals(ctx.status())) {
            return List.of();
        }
        boolean isActiveProviderOrg = ctx.defaultOrganizationId() != null
                && "PROVIDER".equals(ctx.defaultOrganizationType())
                && "ACTIVE".equals(ctx.defaultOrganizationStatus());

        return switch (terminal) {
            case PILOT_ANDROID, PILOT_IOS, PILOT_H5 -> {
                if (isActiveProviderOrg && ctx.activePilot()) {
                    yield List.of(new TargetBucket(DurationIdentityKind.ORG_PILOT, ctx.defaultOrganizationId()));
                }
                yield List.of();
            }
            case ADMIN_WEB -> {
                List<TargetBucket> buckets = new ArrayList<>(2);
                if (isActiveProviderOrg && ctx.activeDefaultMember() && ctx.hasProviderOperator()) {
                    buckets.add(new TargetBucket(DurationIdentityKind.ORG_STAFF, ctx.defaultOrganizationId()));
                }
                if (ctx.hasPlatformRole()) {
                    buckets.add(new TargetBucket(DurationIdentityKind.PLATFORM_STAFF, null));
                }
                yield List.copyOf(buckets);
            }
            case CUSTOMER_ANDROID, CUSTOMER_IOS, CUSTOMER_H5 -> {
                List<TargetBucket> buckets = new ArrayList<>(2);
                // 机构员工在客户 App / H5 浏览或使用工作核销模式均计入员工在线时长
                if (isActiveProviderOrg && ctx.activeDefaultMember() && ctx.hasProviderOperator()) {
                    buckets.add(new TargetBucket(DurationIdentityKind.ORG_STAFF, ctx.defaultOrganizationId()));
                }
                if (ctx.hasCustomer()) {
                    if (tokenEnterpriseId != null && mapper.isActiveEnterpriseMember(ctx.userId(), tokenEnterpriseId)) {
                        buckets.add(new TargetBucket(DurationIdentityKind.CUSTOMER_ENTERPRISE, tokenEnterpriseId));
                    } else {
                        buckets.add(new TargetBucket(DurationIdentityKind.CUSTOMER_PERSONAL, null));
                    }
                }
                yield List.copyOf(buckets);
            }
        };
    }

    private static boolean withinGrace(Instant lastSignal, Instant nowInstant) {
        long gap = Duration.between(lastSignal, nowInstant).getSeconds();
        return gap <= STALE_THRESHOLD_SECONDS;
    }

    private static String bucketKey(String identityKind, UUID scopeKey) {
        return identityKind + ":" + scopeKey;
    }

    private static String requireInstanceId(String raw) {
        String value = raw == null ? "" : raw.strip();
        if (!INSTANCE_ID_PATTERN.matcher(value).matches()) {
            throw new IllegalArgumentException("clientInstanceId is invalid");
        }
        return value;
    }

    private static <E extends Enum<E>> E parseEnum(Class<E> type, String raw, String field) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException(field + " is required");
        }
        try {
            return Enum.valueOf(type, raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException invalid) {
            throw new IllegalArgumentException(field + " is invalid", invalid);
        }
    }

    private Instant nowSecond() {
        return clock.instant().truncatedTo(ChronoUnit.SECONDS);
    }
}
