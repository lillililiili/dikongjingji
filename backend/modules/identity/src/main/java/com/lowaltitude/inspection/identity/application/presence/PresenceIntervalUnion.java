package com.lowaltitude.inspection.identity.application.presence;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * 按北京时间自然日切分并合并多设备重叠在线区间，精确到秒。
 */
public final class PresenceIntervalUnion {

    public static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");
    public static final int SECONDS_PER_DAY = 86_400;

    private PresenceIntervalUnion() {
    }

    public record TimeRange(Instant start, Instant end) {
        public TimeRange {
            if (start == null || end == null || end.isBefore(start)) {
                throw new IllegalArgumentException("invalid time range");
            }
        }
    }

    public record DailySummary(LocalDate statDate, int activeSeconds, int sessionCount, Instant lastActiveAt) {
    }

    /** 返回 [fromInclusive, toInclusive] 覆盖的全部北京时间自然日（按日期升序）。 */
    public static List<LocalDate> beijingDatesBetween(Instant fromInclusive, Instant toInclusive) {
        Instant start = fromInclusive.isBefore(toInclusive) ? fromInclusive : toInclusive;
        Instant end = fromInclusive.isBefore(toInclusive) ? toInclusive : fromInclusive;
        LocalDate first = start.atZone(BEIJING).toLocalDate();
        LocalDate last = end.atZone(BEIJING).toLocalDate();
        List<LocalDate> dates = new ArrayList<>();
        for (LocalDate d = first; !d.isAfter(last); d = d.plusDays(1)) {
            dates.add(d);
        }
        return dates;
    }

    public static Instant beijingDayStart(LocalDate date) {
        return date.atStartOfDay(BEIJING).toInstant();
    }

    public static Instant beijingDayEnd(LocalDate date) {
        return date.plusDays(1).atStartOfDay(BEIJING).toInstant();
    }

    /**
     * 计算指定北京时间自然日 [dayStart, dayEnd) 内多条会话区间去重（求并集）后的总活跃秒数。
     */
    public static DailySummary summarizeDay(LocalDate statDate, List<TimeRange> sessions) {
        Instant dayStart = beijingDayStart(statDate);
        Instant dayEnd = beijingDayEnd(statDate);

        List<TimeRange> clipped = new ArrayList<>();
        int overlappingCount = 0;
        Instant maxActive = null;

        for (TimeRange session : sessions) {
            // 与当日 [dayStart, dayEnd) 有交集（或点接触落在当日内）
            boolean touchesDay = session.start().equals(session.end())
                    ? (!session.start().isBefore(dayStart) && session.start().isBefore(dayEnd))
                    : (session.end().isAfter(dayStart) && session.start().isBefore(dayEnd));
            if (!touchesDay) {
                continue;
            }
            overlappingCount++;
            Instant effectiveEnd = session.end().isAfter(dayEnd) ? dayEnd : session.end();
            if (maxActive == null || effectiveEnd.isAfter(maxActive)) {
                maxActive = effectiveEnd;
            }
            Instant s = session.start().isBefore(dayStart) ? dayStart : session.start();
            Instant e = effectiveEnd;
            if (e.isAfter(s)) {
                clipped.add(new TimeRange(s, e));
            }
        }

        if (clipped.isEmpty()) {
            return new DailySummary(statDate, 0, overlappingCount, maxActive);
        }

        clipped.sort(Comparator.comparing(TimeRange::start).thenComparing(TimeRange::end));

        long totalSeconds = 0L;
        Instant curStart = clipped.get(0).start();
        Instant curEnd = clipped.get(0).end();

        for (int i = 1; i < clipped.size(); i++) {
            TimeRange next = clipped.get(i);
            if (!next.start().isAfter(curEnd)) {
                if (next.end().isAfter(curEnd)) {
                    curEnd = next.end();
                }
            } else {
                totalSeconds += Duration.between(curStart, curEnd).getSeconds();
                curStart = next.start();
                curEnd = next.end();
            }
        }
        totalSeconds += Duration.between(curStart, curEnd).getSeconds();
        int clamped = (int) Math.max(0L, Math.min(SECONDS_PER_DAY, totalSeconds));
        return new DailySummary(statDate, clamped, overlappingCount, maxActive);
    }
}
