package com.lowaltitude.inspection.identity.application.presence;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import com.lowaltitude.inspection.identity.application.presence.PresenceIntervalUnion.DailySummary;
import com.lowaltitude.inspection.identity.application.presence.PresenceIntervalUnion.TimeRange;
import org.junit.jupiter.api.Test;

class PresenceIntervalUnionTest {

    @Test
    void deduplicatesOverlappingMultiDeviceIntervalsToTheExactSecond() {
        LocalDate day = LocalDate.of(2026, 12, 25);
        // 北京时间 10:00:00 = UTC 02:00:00
        TimeRange deviceA = new TimeRange(
                Instant.parse("2026-12-25T02:00:00Z"),
                Instant.parse("2026-12-25T02:10:00Z")); // 600s
        TimeRange deviceB = new TimeRange(
                Instant.parse("2026-12-25T02:05:00Z"),
                Instant.parse("2026-12-25T02:15:30Z")); // 630s, 300s overlap
        TimeRange laterSession = new TimeRange(
                Instant.parse("2026-12-25T04:00:00Z"),
                Instant.parse("2026-12-25T04:01:15Z")); // 75s

        DailySummary summary = PresenceIntervalUnion.summarizeDay(day, List.of(deviceB, laterSession, deviceA));

        // 并集 = [10:00:00, 10:15:30] (930s) + [12:00:00, 12:01:15] (75s) = 1005s
        assertThat(summary.activeSeconds()).isEqualTo(1005);
        assertThat(summary.sessionCount()).isEqualTo(3);
        assertThat(summary.lastActiveAt()).isEqualTo(Instant.parse("2026-12-25T04:01:15Z"));
    }

    @Test
    void splitsMidnightSessionAcrossBeijingCalendarDaysWithoutLossOrDoubleCount() {
        // 北京时间 2026-12-25 23:50:00 (UTC 15:50:00) 至 2026-12-26 00:12:05 (UTC 16:12:05) = 共 1325 秒
        Instant start = Instant.parse("2026-12-25T15:50:00Z");
        Instant end = Instant.parse("2026-12-25T16:12:05Z");
        TimeRange crossMidnight = new TimeRange(start, end);

        List<LocalDate> dates = PresenceIntervalUnion.beijingDatesBetween(start, end);
        assertThat(dates).containsExactly(LocalDate.of(2026, 12, 25), LocalDate.of(2026, 12, 26));

        DailySummary day1 = PresenceIntervalUnion.summarizeDay(LocalDate.of(2026, 12, 25), List.of(crossMidnight));
        DailySummary day2 = PresenceIntervalUnion.summarizeDay(LocalDate.of(2026, 12, 26), List.of(crossMidnight));

        assertThat(day1.activeSeconds()).isEqualTo(600);
        assertThat(day2.activeSeconds()).isEqualTo(725);
        assertThat(day1.activeSeconds() + day2.activeSeconds()).isEqualTo(1325);
    }
}
