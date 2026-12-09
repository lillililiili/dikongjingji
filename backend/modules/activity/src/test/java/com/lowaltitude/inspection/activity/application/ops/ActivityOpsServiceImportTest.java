package com.lowaltitude.inspection.activity.application.ops;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.activity.application.ops.ActivityOpsServiceTest.FakeMapper;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsServiceTest.FakeSession;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsViews.Operator;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.Test;

/**
 * 批量导入 ACTIVITIES 类写进活动模块（{@link ActivityOpsService#importActivities}）：新建、同 ID 更新、
 * 场次按开始时间对齐（对上改、没对上建、多出来的删）、有报名或候补的场次不删只停售、每个活动一条 IMPORT 记录。
 */
class ActivityOpsServiceImportTest {

    private static final Instant NOW = Instant.parse("2026-11-30T02:00:00Z");
    private static final OffsetDateTime AT = NOW.atOffset(ZoneOffset.UTC);
    private static final UUID ORGANIZER = UUID.fromString("a1000000-0000-4000-8000-000000000001");
    private static final UUID CO_ORGANIZER = UUID.fromString("a1000000-0000-4000-8000-000000000002");
    private static final UUID ACTIVITY = UUID.fromString("a2000000-0000-4000-8000-000000000101");
    private static final Operator OPERATOR = new Operator(UUID.fromString("90000000-0000-4000-8000-0000000000b1"),
            "平台运营（示例）");
    private static final String BATCH = "批次 e8000000";

    private final FakeMapper mapper = new FakeMapper();
    private final ActivityOpsService service = new ActivityOpsService(mapper,
            id -> Optional.ofNullable(Map.of(
                    ORGANIZER, new ActivityOpsPorts.Organization(ORGANIZER, "示例青少年科技机构", "PROVIDER"),
                    CO_ORGANIZER, new ActivityOpsPorts.Organization(CO_ORGANIZER, "东营城市运营中心", "PLATFORM"))
                    .get(id)),
            code -> "370500".equals(code) ? Optional.of("东营市") : Optional.empty(),
            Clock.fixed(NOW, ZoneOffset.UTC));

    @Test
    void aNewIdCreatesThePublishedActivityWithItsSessionsAndOneImportRecord() {
        List<ActivityImport.Written> written = service.importActivities(List.of(activity("PUBLISHED",
                session("上午场", AT.plusDays(10), 30, "ACTIVE"), session("下午场", AT.plusDays(10).plusHours(5), 20,
                        "CANCELLED"))), BATCH, OPERATOR);

        assertThat(written).containsExactly(new ActivityImport.Written("ACT-1", ACTIVITY, true));
        ActivityOpsViews.OpsActivityView view = service.activity(ACTIVITY);
        assertThat(view.status()).isEqualTo(ActivityOpsViews.OpsActivityStatus.PUBLISHED);
        assertThat(view.firstPublishedAt()).isEqualTo(AT);
        assertThat(view.title()).isEqualTo("青少年无人机编程挑战赛");
        assertThat(view.priceAmountMinor()).isEqualTo(12000L);
        assertThat(view.coOrganizer().name()).isEqualTo("东营城市运营中心");
        assertThat(view.waitlistAllowed()).isFalse();
        assertThat(view.teamEnrollmentAllowed()).isFalse();
        assertThat(view.enrollmentNotice()).isNull();
        assertThat(mapper.activities.get(ACTIVITY).longitude).isEqualTo(118.5823);
        assertThat(mapper.activities.get(ACTIVITY).latitude).isEqualTo(37.4487);
        assertThat(view.sessions()).extracting(ActivityOpsViews.OpsActivitySessionView::label,
                        ActivityOpsViews.OpsActivitySessionView::capacity, ActivityOpsViews.OpsActivitySessionView::cancelled)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("上午场", 30, false),
                        org.assertj.core.groups.Tuple.tuple("下午场", 20, true));
        assertThat(mapper.changes).singleElement().satisfies(change -> {
            assertThat(change.action()).isEqualTo("IMPORT");
            assertThat(change.subjectType()).isEqualTo("ACTIVITY");
            assertThat(change.summary()).isEqualTo("批量导入（批次 e8000000）新建活动“青少年无人机编程挑战赛”，"
                    + "场次 新建 2、更新 0、删除 0，状态 PUBLISHED");
            assertThat(change.operatorName()).isEqualTo("平台运营（示例）");
        });
    }

    @Test
    void theSameIdAgainUpdatesTheColumnsButKeepsSwitchesNoticeAndFirstPublication() {
        service.importActivities(List.of(activity("PUBLISHED", session("上午场", AT.plusDays(10), 30, "ACTIVE"))),
                BATCH, OPERATOR);
        // 运营端随后在页面上打开了候补、填了报名须知：再导入一次不能把它们冲掉。
        ActivityOpsViews.OpsActivityView before = service.activity(ACTIVITY);
        service.update(ACTIVITY, new ActivityOpsViews.ActivityDraft("CONTEST", before.title(), before.subtitle(),
                before.coverUrl(), List.of(), ORGANIZER, CO_ORGANIZER, "370500", before.venueName(),
                before.venueAddress(), null, "PER_PERSON", 12000L, null, null, null, null, "开始前 48 小时可退",
                "到场出示凭证", true, null, null, null), before.version(), OPERATOR);

        List<ActivityImport.Written> written = service.importActivities(List.of(new ActivityImport.Activity(ACTIVITY,
                "ACT-1", ORGANIZER, null, "TRAINING", "无人机操控训练营", null, null, "370500", "东营体验馆",
                "东营市东城示例路 1 号", null, null, "周末两场", "FREE", null, 8, 14, null, null, null, "OFFLINE",
                List.of(session("上午场", AT.plusDays(10), 40, "ACTIVE")))), "批次 f9000000", OPERATOR);

        assertThat(written).containsExactly(new ActivityImport.Written("ACT-1", ACTIVITY, false));
        ActivityOpsViews.OpsActivityView view = service.activity(ACTIVITY);
        assertThat(view.type()).isEqualTo(com.lowaltitude.inspection.activity.application.ActivityType.TRAINING);
        assertThat(view.title()).isEqualTo("无人机操控训练营");
        assertThat(view.coOrganizer()).isNull();
        assertThat(view.priceMode()).isEqualTo(com.lowaltitude.inspection.activity.application.ActivityPriceMode.FREE);
        assertThat(view.priceAmountMinor()).isNull();
        assertThat(view.minAge()).isEqualTo(8);
        assertThat(view.status()).isEqualTo(ActivityOpsViews.OpsActivityStatus.OFFLINE);
        assertThat(view.firstPublishedAt()).isEqualTo(AT);
        assertThat(view.waitlistAllowed()).isTrue();
        assertThat(view.enrollmentNotice()).isEqualTo("到场出示凭证");
        assertThat(view.meetingPoint()).isEqualTo(before.meetingPoint());
        assertThat(mapper.activities.get(ACTIVITY).longitude).isEqualTo(118.5823);
        assertThat(view.sessions()).singleElement().satisfies(session -> {
            assertThat(session.capacity()).isEqualTo(40);
            assertThat(session.version()).isEqualTo(1);
        });
        assertThat(mapper.changes).hasSize(3);
        assertThat(mapper.changes.get(2).summary()).isEqualTo("批量导入（批次 f9000000）更新活动“无人机操控训练营”，"
                + "场次 新建 0、更新 1、删除 0，状态 OFFLINE");
    }

    @Test
    void sessionsAreAlignedByStartTimeMatchedOnesChangeNewOnesAppearLeftoversGo() {
        OffsetDateTime first = AT.plusDays(10);
        OffsetDateTime second = AT.plusDays(11);
        OffsetDateTime third = AT.plusDays(12);
        service.importActivities(List.of(activity("DRAFT", session("第一场", first, 30, "ACTIVE"),
                session("第二场", second, 30, "ACTIVE"))), BATCH, OPERATOR);
        UUID firstId = sessionAt(first).id;

        service.importActivities(List.of(activity("DRAFT", session("第一场（改）", first.withOffsetSameInstant(
                ZoneOffset.ofHours(8)), 50, "ACTIVE"), session("第三场", third, 10, "ACTIVE"))), BATCH, OPERATOR);

        assertThat(mapper.sessions.values()).extracting(s -> s.label, s -> s.startsAt, s -> s.capacity)
                .containsExactlyInAnyOrder(org.assertj.core.groups.Tuple.tuple("第一场（改）", first, 50),
                        org.assertj.core.groups.Tuple.tuple("第三场", third, 10));
        // 对上的是同一条记录（ID 不变），不是删了重建。
        assertThat(mapper.sessions).containsKey(firstId);
        assertThat(mapper.changes.get(1).summary()).contains("场次 新建 1、更新 1、删除 1");
    }

    @Test
    void aLeftoverSessionWithEnrollmentsOrWaitlistIsStoppedNotDeletedAndTheRecordSaysSo() {
        OffsetDateTime first = AT.plusDays(10);
        OffsetDateTime second = AT.plusDays(11);
        OffsetDateTime third = AT.plusDays(12);
        service.importActivities(List.of(activity("PUBLISHED", session("第一场", first, 30, "ACTIVE"),
                session("第二场", second, 30, "ACTIVE"), session("第三场", third, 30, "ACTIVE"))), BATCH, OPERATOR);
        FakeSession enrolled = sessionAt(first);
        enrolled.enrollmentCount = 2;
        enrolled.enrolledCount = 2;
        FakeSession waitlisted = sessionAt(second);
        waitlisted.waitlistCount = 1;

        service.importActivities(List.of(activity("PUBLISHED")), BATCH, OPERATOR);

        assertThat(mapper.sessions).hasSize(2).containsKeys(enrolled.id, waitlisted.id);
        assertThat(enrolled.saleStatus).isEqualTo("STOPPED");
        assertThat(waitlisted.saleStatus).isEqualTo("STOPPED");
        assertThat(mapper.changes.get(1).summary()).isEqualTo("批量导入（批次 e8000000）更新活动“青少年无人机编程挑战赛”，"
                + "场次 新建 0、更新 0、删除 1、有报名不能删改为停售 2，状态 PUBLISHED");

        // 再导一次：已经停售的保持原样，不再记为停售。
        service.importActivities(List.of(activity("PUBLISHED")), BATCH, OPERATOR);
        assertThat(mapper.changes.get(2).summary()).contains("场次 新建 0、更新 0、删除 0，状态 PUBLISHED");
    }

    @Test
    void matchedSessionsFollowTheOpsRulesForEnrolledAndStartedOnes() {
        OffsetDateTime first = AT.plusDays(10);
        service.importActivities(List.of(activity("PUBLISHED", session("第一场", first, 30, "ACTIVE"))), BATCH,
                OPERATOR);
        FakeSession enrolled = sessionAt(first);
        enrolled.enrollmentCount = 5;
        enrolled.enrolledCount = 5;

        // 有人报名：名额不能少于已报名数，结束时间不能改；名额改大照常。
        assertRejected(ActivityOpsError.CAPACITY_BELOW_ENROLLED, () -> service.importActivities(List.of(
                activity("PUBLISHED", session("第一场", first, 3, "ACTIVE"))), BATCH, OPERATOR));
        assertRejected(ActivityOpsError.SESSION_HAS_ENROLLMENTS, () -> service.importActivities(List.of(
                activity("PUBLISHED", new ActivityImport.Session("第一场", first, first.plusHours(6), null,
                        first.minusDays(1), 30, "ACTIVE"))), BATCH, OPERATOR));
        service.importActivities(List.of(activity("PUBLISHED", session("第一场", first, 60, "ACTIVE"))), BATCH,
                OPERATOR);
        assertThat(enrolled.capacity).isEqualTo(60);

        // 已经开始的场次不再改，记录里写明。
        FakeSession started = new FakeSession();
        started.id = UUID.randomUUID();
        started.activityId = ACTIVITY;
        started.label = "早场";
        started.startsAt = AT.minusHours(1);
        started.enrollmentClosesAt = AT.minusHours(2);
        started.capacity = 10;
        mapper.sessions.put(started.id, started);
        service.importActivities(List.of(activity("PUBLISHED", session("第一场", first, 60, "ACTIVE"),
                new ActivityImport.Session("早场（改）", AT.minusHours(1), null, null, AT.minusHours(2), 99, "ACTIVE"))),
                BATCH, OPERATOR);
        assertThat(started.label).isEqualTo("早场");
        assertThat(started.capacity).isEqualTo(10);
        assertThat(mapper.changes.get(mapper.changes.size() - 1).summary()).contains("已开始未改 1");
    }

    @Test
    void badRecordsAreRejectedBeforeAnythingIsWritten() {
        assertThatThrownBy(() -> service.importActivities(List.of(new ActivityImport.Activity(null, "ACT-1", ORGANIZER,
                null, "CONTEST", "x", null, null, "370500", "馆", "址", null, null, null, "FREE", null, null, null, null,
                null, null, "DRAFT", List.of())), BATCH, OPERATOR)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.importActivities(List.of(new ActivityImport.Activity(ACTIVITY, "ACT-1",
                ORGANIZER, null, "CONTEST", "x", null, null, "370500", "馆", "址", 118.5, null, null, "FREE", null, null,
                null, null, null, null, "DRAFT", List.of())), BATCH, OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.importActivities(List.of(activity("DELETED")), BATCH, OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.importActivities(List.of(activity("DRAFT", new ActivityImport.Session(null,
                AT.plusDays(1), null, null, AT.plusDays(2), 10, "ACTIVE"))), BATCH, OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.importActivities(List.of(activity("DRAFT")), BATCH, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(mapper.changes).isEmpty();
        assertThat(mapper.sessions).isEmpty();
    }

    private static ActivityImport.Activity activity(String status, ActivityImport.Session... sessions) {
        return new ActivityImport.Activity(ACTIVITY, "ACT-1", ORGANIZER, CO_ORGANIZER, "CONTEST", "青少年无人机编程挑战赛",
                "图形化编程 · 现场闯关", "https://cdn.example.com/cover.jpg", "370500", "东营体验馆", "东营市东城示例路 1 号",
                118.5823, 37.4487, null, "PER_PERSON", 12000L, null, null, "8–14 岁", "每场 30 人", "开始前 48 小时可退",
                status, List.of(sessions));
    }

    private static ActivityImport.Session session(String label, OffsetDateTime startsAt, int capacity,
                                                  String status) {
        return new ActivityImport.Session(label, startsAt, startsAt.plusHours(3), startsAt.minusHours(1),
                startsAt.minusDays(1), capacity, status);
    }

    private FakeSession sessionAt(OffsetDateTime startsAt) {
        return mapper.sessions.values().stream().filter(s -> s.startsAt.isEqual(startsAt)).findFirst().orElseThrow();
    }

    private static void assertRejected(ActivityOpsError error, Runnable call) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(OpsException.class,
                exception -> assertThat(exception.error()).isEqualTo(error));
    }
}
