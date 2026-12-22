package com.lowaltitude.inspection.course.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.OptionalInt;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.course.application.ops.CourseOpsViews.BundledProduct;
import com.lowaltitude.inspection.course.application.CourseException.Error;
import com.lowaltitude.inspection.course.application.ops.CourseOpsError;
import com.lowaltitude.inspection.course.application.ops.CourseOpsService;
import com.lowaltitude.inspection.course.application.ops.CourseOpsViews.CourseDraft;
import com.lowaltitude.inspection.course.application.ops.CourseOpsViews.CreateCommand;
import com.lowaltitude.inspection.course.application.ops.CourseOpsViews.Operator;
import com.lowaltitude.inspection.course.infrastructure.persistence.CourseMapper;
import com.lowaltitude.inspection.course.infrastructure.persistence.CourseMapper.BundleRow;
import com.lowaltitude.inspection.course.infrastructure.persistence.CourseMapper.CourseRow;
import com.lowaltitude.inspection.course.infrastructure.persistence.CourseMapper.EnrollmentRow;
import com.lowaltitude.inspection.course.infrastructure.persistence.CourseMapper.LessonRow;
import com.lowaltitude.inspection.course.infrastructure.persistence.CourseMapper.ProgressRow;
import com.lowaltitude.inspection.course.infrastructure.persistence.CourseOpsMapper;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * 课程的规则（S5-5）：列表只保留可单独购买的录播课；购买的拒绝顺序和已有待付款的直接返回；
 * 付款到账时已经开通着就收不下；附带课程开通一次；学习先拿播放地址再算学完；退款的四种拒绝。
 * SQL 本身在真实库上由冒烟脚本 infra/scripts/trade-smoke/course.cjs 验证。
 */
class CourseServiceTest {

    private static final Instant NOW = Instant.parse("2026-11-23T02:00:00Z");
    private static final OffsetDateTime AT = OffsetDateTime.ofInstant(NOW, ZoneOffset.UTC);
    private static final UUID ACCOUNT = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID ORG = UUID.fromString("a1000000-0000-4000-8000-000000000003");
    private static final UUID FLY = UUID.fromString("d7c00000-0000-4000-8000-000000000001");
    private static final UUID CAMP = UUID.fromString("d7c00000-0000-4000-8000-000000000003");
    private static final UUID CERT = UUID.fromString("d7c00000-0000-4000-8000-000000000004");
    private static final UUID ACTIVITY = UUID.fromString("a2000000-0000-4000-8000-000000000002");
    private static final UUID CHAPTER = UUID.randomUUID();
    private static final UUID TRIAL = UUID.randomUUID();
    private static final UUID PAID_LESSON = UUID.randomUUID();
    private static final UUID TRADE_ORDER = UUID.randomUUID();

    private final CourseMapper mapper = mock(CourseMapper.class);
    private final CoursePorts.Payments payments = mock(CoursePorts.Payments.class);
    private final CoursePorts.Organizations organizations = mock(CoursePorts.Organizations.class);
    private final CoursePorts.TrialEntries trialEntries = mock(CoursePorts.TrialEntries.class);
    private final CourseService service = new CourseService(mapper, payments, organizations, trialEntries,
            Clock.fixed(NOW, ZoneOffset.UTC));

    @BeforeEach
    void organizationsAreKnown() {
        when(organizations.names(anyCollection())).thenReturn(Map.of(ORG, "示例培训机构"));
        when(organizations.reviewed(anyCollection())).thenReturn(Set.of());
        when(mapper.findLessons(anyCollection())).thenAnswer(call -> {
            Collection<?> ids = call.getArgument(0);
            return ids.contains(FLY) ? List.of(lesson(TRIAL, true, 1), lesson(PAID_LESSON, false, 2)) : List.of();
        });
    }

    // ---- 列表 ----

    @Test
    void onlyListedRecordingsWithPricesAndLessonsAreCounted() {
        when(mapper.findListedCourses(isNull(), anyInt())).thenReturn(List.of(
                online(FLY, 19900L, "LISTED"), offline(CAMP, ACTIVITY), online(CERT, null, "LISTED"),
                online(UUID.randomUUID(), 300L, "LISTED")));

        CoursePageView page = service.list("370500", null, null, "PRICE_ASC", 1, 20);

        assertThat(page.items()).extracting(CourseCardView::courseId).containsExactly(FLY);
        assertThat(page.items().getFirst().activityId()).isNull();
        assertThat(page.items().getFirst().price()).isEqualTo(new CoursePriceView(CoursePriceMode.FIXED, 19900L));
        assertThat(page.total()).isEqualTo(1);
        assertThatThrownBy(() -> service.list("东营", null, null, null, 1, 20)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.list("370500", "COOKING", null, null, 1, 20))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void onlyPublishedTrialEntriesOpenTheirLinkedCourse() {
        UUID trialEntry = UUID.randomUUID();
        CourseRow linked = online(FLY, 19900L, "LISTED", trialEntry);
        when(mapper.findCourse(FLY)).thenReturn(linked);
        when(mapper.findCourseByExperience(trialEntry)).thenReturn(linked);
        when(trialEntries.publishedCourseTrialMinutes(trialEntry)).thenReturn(OptionalInt.of(30));
        assertThat(service.trial(null, trialEntry).courseId()).isEqualTo(FLY);
        assertThat(service.trial(FLY, null).experienceItemId()).isEqualTo(trialEntry);
        assertThat(service.detail(FLY).experienceItemId()).isEqualTo(trialEntry);

        when(trialEntries.publishedCourseTrialMinutes(trialEntry)).thenReturn(OptionalInt.of(0));
        assertThat(service.trial(null, trialEntry).experienceItemId()).isNull();
        when(trialEntries.publishedCourseTrialMinutes(trialEntry)).thenReturn(OptionalInt.empty());
        assertThatThrownBy(() -> service.trial(null, trialEntry)).isInstanceOf(CourseException.class);
        assertThat(service.trial(FLY, null).courseId()).isEqualTo(FLY);
        assertThat(service.trial(FLY, null).experienceItemId()).isNull();
    }

    @Test
    void onlineCourseUpdatesLockNewTrialEntriesBeforeBindingThem() {
        CourseOpsMapper writes = mock(CourseOpsMapper.class);
        CourseOpsService operations = new CourseOpsService(mapper, writes, organizations, payments,
                Clock.fixed(NOW, ZoneOffset.UTC));
        UUID trial = UUID.randomUUID();
        when(organizations.canHostCourses(ORG)).thenReturn(true);
        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, 19900L, "DRAFT"));
        CourseDraft edit = new CourseDraft("DRONE", "录播课", null, ORG, null, List.of(), 19900L, 365,
                null, null, null, List.of(), List.of(), List.of(), trial, List.of(), null, null, 0);
        Operator operator = new Operator(ACCOUNT, "课程运营");
        assertThatThrownBy(() -> operations.update(FLY, edit, 1, operator))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("试听项目");
        verify(writes, never()).countExperienceTaken(trial, FLY);

        when(writes.lockExperienceItem(trial)).thenReturn(trial);
        when(writes.countExperienceTaken(trial, FLY)).thenReturn(1L);
        assertThatThrownBy(() -> operations.update(FLY, edit, 1, operator)).isInstanceOfSatisfying(OpsException.class,
                failure -> assertThat(failure.error()).isEqualTo(CourseOpsError.EXPERIENCE_TAKEN));
    }

    @Test
    void courseEditsRejectLegacyModesAndActivityAndProductBindingChanges() {
        CourseOpsMapper writes = mock(CourseOpsMapper.class);
        CourseOpsService operations = new CourseOpsService(mapper, writes, organizations, payments,
                Clock.fixed(NOW, ZoneOffset.UTC));
        when(organizations.canHostCourses(ORG)).thenReturn(true);
        Operator operator = new Operator(ACCOUNT, "课程运营");
        CreateCommand offline = new CreateCommand("OFFLINE", "DRONE", "线下班", ORG, ACTIVITY);
        assertThatThrownBy(() -> operations.create(offline, operator))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> operations.createForOrg(ORG, offline, operator))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> operations.create(new CreateCommand("ONLINE", "ROBOT", "录播", ORG, ACTIVITY), operator))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("不能关联活动");
        when(mapper.findCourse(CAMP)).thenReturn(offline(CAMP, ACTIVITY));
        when(mapper.lockCourse(CAMP)).thenReturn(offline(CAMP, ACTIVITY));
        assertThatThrownBy(() -> operations.course(CAMP)).isInstanceOf(OpsException.class);
        assertThatThrownBy(() -> operations.list(CAMP, 1, operator)).isInstanceOf(OpsException.class);

        UUID existing = UUID.randomUUID();
        UUID added = UUID.randomUUID();
        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, 19900L, "DRAFT"));
        when(writes.findBundledProducts(FLY)).thenReturn(List.of(new BundledProduct(existing, "编程小车")));
        CourseDraft edit = new CourseDraft("DRONE", "录播课", null, ORG, null, List.of(), 19900L, 365,
                null, null, null, List.of(), List.of(), List.of(), null,
                List.of(existing, added), null, null, 0);
        assertThatThrownBy(() -> operations.update(FLY, edit, 1, operator))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("商品管理");
    }

    @Test
    void listedCoursesRetainTheirRequiredFieldsAndOnlyUnlistOnce() {
        CourseOpsMapper writes = mock(CourseOpsMapper.class);
        CourseOpsService operations = new CourseOpsService(mapper, writes, organizations, payments,
                Clock.fixed(NOW, ZoneOffset.UTC));
        CourseRow listed = online(FLY, 19900L, "LISTED");
        when(mapper.lockCourse(FLY)).thenReturn(listed);
        when(mapper.findCourse(FLY)).thenReturn(listed);
        when(writes.bumpVersion(eq(FLY), eq(1), any())).thenReturn(1);
        Operator operator = new Operator(ACCOUNT, "课程运营");

        assertThatThrownBy(() -> operations.outline(FLY, 1, List.of(), operator)).isInstanceOfSatisfying(
                OpsException.class, ex -> {
                    assertThat(ex.error()).isEqualTo(CourseOpsError.PUBLISH_INCOMPLETE);
                    assertThat(ex.details()).containsKey("missing");
                });
        assertThatThrownBy(() -> operations.list(FLY, 1, operator)).isInstanceOfSatisfying(OpsException.class,
                ex -> assertThat(ex.error()).isEqualTo(CourseOpsError.STATUS_CONFLICT));

        when(writes.setStatus(eq(FLY), eq(1), eq("UNLISTED"), any())).thenReturn(1);
        CourseRow unlisted = online(FLY, 19900L, "UNLISTED");
        when(mapper.findCourse(FLY)).thenReturn(unlisted);
        assertThat(operations.unlist(FLY, 1, operator).status().name()).isEqualTo("UNLISTED");
        when(mapper.lockCourse(FLY)).thenReturn(unlisted);
        assertThatThrownBy(() -> operations.unlist(FLY, 1, operator)).isInstanceOfSatisfying(OpsException.class,
                ex -> assertThat(ex.error()).isEqualTo(CourseOpsError.STATUS_CONFLICT));
    }

    @Test
    void anUnlistedCourseGoesBackUpWithoutTheFirstListingChecks() {
        CourseOpsMapper writes = mock(CourseOpsMapper.class);
        CourseOpsService operations = new CourseOpsService(mapper, writes, organizations, payments,
                Clock.fixed(NOW, ZoneOffset.UTC));
        Operator operator = new Operator(ACCOUNT, "课程运营");
        // 没封面、没课时的种子课：草稿第一次上架要补齐。
        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, 19900L, "DRAFT"));
        assertThatThrownBy(() -> operations.list(FLY, 1, operator)).isInstanceOfSatisfying(OpsException.class, ex -> {
            assertThat(ex.error()).isEqualTo(CourseOpsError.PUBLISH_INCOMPLETE);
            assertThat(ex.details()).containsKey("missing");
        });
        verify(writes, never()).setStatus(eq(FLY), eq(1), eq("LISTED"), any());

        // 同样的内容下架后重新上架：下架只是暂停售卖，不重复校验。
        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, 19900L, "UNLISTED"));
        when(writes.setStatus(eq(FLY), eq(1), eq("LISTED"), any())).thenReturn(1);
        when(mapper.findCourse(FLY)).thenReturn(online(FLY, 19900L, "LISTED"));
        assertThat(operations.list(FLY, 1, operator).status().name()).isEqualTo("LISTED");
    }

    // ---- 购买 ----

    @Test
    void buyingIsRefusedInTheOrderThePageNeedsAndAPendingOneComesBack() {
        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, null, "LISTED"));
        refused(() -> service.enroll(ACCOUNT, UUID.randomUUID(), FLY, 19900L), Error.NOT_PURCHASABLE);

        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, 19900L, "LISTED"));
        when(mapper.findLiveEnrollments(ACCOUNT, FLY)).thenReturn(List.of(enrollment("ACTIVE", "PURCHASE", AT, null)));
        refused(() -> service.enroll(ACCOUNT, UUID.randomUUID(), FLY, 19900L), Error.ALREADY_OWNED);

        EnrollmentRow pending = enrollment("PENDING_PAYMENT", "PURCHASE", null, null);
        when(mapper.findLiveEnrollments(ACCOUNT, FLY)).thenReturn(List.of(pending));
        when(mapper.findEnrollment(ACCOUNT, pending.id())).thenReturn(pending);
        when(mapper.findCourse(FLY)).thenReturn(online(FLY, 19900L, "LISTED"));
        CourseEnrollResult again = service.enroll(ACCOUNT, UUID.randomUUID(), FLY, 19900L);
        assertThat(again.created()).isFalse();
        assertThat(again.enrollment().enrollmentId()).isEqualTo(pending.id());

        when(mapper.findLiveEnrollments(ACCOUNT, FLY)).thenReturn(List.of());
        when(payments.merchantCanCollect(ORG)).thenReturn(false);
        refused(() -> service.enroll(ACCOUNT, UUID.randomUUID(), FLY, 19900L), Error.PAYMENT_UNAVAILABLE);
        when(payments.merchantCanCollect(ORG)).thenReturn(true);
        refused(() -> service.enroll(ACCOUNT, UUID.randomUUID(), FLY, 9900L), Error.AMOUNT_CHANGED);
        verify(payments, never()).open(any());
    }

    // 身份 V013：开课机构资质没审核通过，课程详情、试听、购买都当作没上架。
    @Test
    void aCourseOfASuspendedOrganizationCannotBeSeenTriedOrBought() {
        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, 19900L, "LISTED"));
        when(mapper.findCourse(FLY)).thenReturn(online(FLY, 19900L, "LISTED"));
        when(mapper.isListingSuspended(ORG)).thenReturn(true);

        refused(() -> service.enroll(ACCOUNT, UUID.randomUUID(), FLY, 19900L), Error.NOT_PURCHASABLE);
        refused(() -> service.trial(FLY, null), Error.NOT_FOUND);
        refused(() -> service.mine(ACCOUNT, FLY), Error.NOT_FOUND);
        verify(payments, never()).open(any());
    }

    @Test
    void aPurchaseOpensOneTradeOrderForTheOrganizationWithAFifteenMinuteWindow() {
        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, 19900L, "LISTED"));
        when(mapper.findCourse(FLY)).thenReturn(online(FLY, 19900L, "LISTED"));
        when(payments.merchantCanCollect(ORG)).thenReturn(true);
        when(payments.open(any())).thenAnswer(call -> new CoursePorts.OpenedPayment(TRADE_ORDER,
                ((CoursePorts.OpenPayment) call.getArgument(0)).payBefore()));
        when(mapper.findEnrollment(eq(ACCOUNT), any())).thenAnswer(call -> new EnrollmentRow(call.getArgument(1), ACCOUNT,
                FLY, "PURCHASE", "PENDING_PAYMENT", 19900, TRADE_ORDER, AT.plusMinutes(15), null, null, null, null, null,
                null, null, null, null, null, null, 0, AT));

        CourseEnrollResult result = service.enroll(ACCOUNT, UUID.randomUUID(), FLY, 19900L);

        ArgumentCaptor<CoursePorts.OpenPayment> opened = ArgumentCaptor.forClass(CoursePorts.OpenPayment.class);
        verify(payments).open(opened.capture());
        assertThat(opened.getValue().organizationId()).isEqualTo(ORG);
        assertThat(opened.getValue().optionName()).isEqualTo("单人账号");
        assertThat(opened.getValue().amountMinor()).isEqualTo(19900);
        assertThat(opened.getValue().payBefore()).isEqualTo(NOW.plus(Duration.ofMinutes(15)));
        assertThat(result.created()).isTrue();
        assertThat(result.enrollment().status()).isEqualTo(CourseEnrollmentStatus.PENDING_PAYMENT);
        assertThat(result.enrollment().refundability().refundable()).isFalse();
    }

    // ---- 付款到账、附带开通 ----

    @Test
    void aPaymentForACourseAlreadyOpenIsRefusedSoTradeRefundsIt() {
        EnrollmentRow pending = enrollment("PENDING_PAYMENT", "PURCHASE", null, null);
        EnrollmentRow bundled = enrollment("ACTIVE", "BUNDLE", AT, null);
        when(mapper.findPaidEnrollment(pending.id(), TRADE_ORDER)).thenReturn(pending);
        when(mapper.lockPaidEnrollment(pending.id(), TRADE_ORDER)).thenReturn(pending);
        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, 19900L, "LISTED"));
        when(mapper.findLiveEnrollments(ACCOUNT, FLY)).thenReturn(List.of(pending, bundled));

        assertThat(service.onPaymentConfirmed(TRADE_ORDER, pending.id())).isFalse();
        verify(mapper).closeUnpaid(pending.id(), AT);
        verify(mapper, never()).activate(any(), any(), any());

        when(mapper.findLiveEnrollments(ACCOUNT, FLY)).thenReturn(List.of(pending));
        assertThat(service.onPaymentConfirmed(TRADE_ORDER, pending.id())).isTrue();
        // 2026-12-02：过了 7 天退款期课程算自然完结，交易订单到点标为已完成。
        verify(payments).scheduleCompletion(TRADE_ORDER, AT.plusDays(7).toInstant());
        verify(mapper).activate(pending.id(), AT.plusDays(365), AT);
    }

    @Test
    void aGiftSnapshotCannotBeFulfilledByADifferentOfferOfTheSameProduct() {
        UUID order = UUID.randomUUID();
        service.snapshotGifts(order);
        verify(mapper).snapshotGifts(order);
        when(mapper.findBundledCourses(order)).thenReturn(List.of(new BundleRow(FLY, UUID.randomUUID())));
        var lines = List.of(new CourseService.BundledLine(UUID.randomUUID(), "编程小车", "标准套装"));
        assertThat(service.grantBundled(ACCOUNT, order, "MO2", lines, NOW)).isZero();
        verify(mapper, never()).lockCourse(any());
    }

    @Test
    void aCompletedMallOrderOpensItsBundledCourseOnceAndSkipsOnesAlreadyOpen() {
        UUID offer = UUID.randomUUID();
        UUID orderId = UUID.randomUUID();
        when(mapper.findBundledCourses(orderId)).thenReturn(List.of(new BundleRow(FLY, offer)));
        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, null, "LISTED"));
        when(mapper.insertBundle(any(), eq(ACCOUNT), eq(FLY), any(), eq(orderId), eq("MO1"), eq("编程机器人探索套装"),
                eq("标准套装（1 台 + 数字课程）"), any())).thenReturn(1);

        List<CourseService.BundledLine> lines = List.of(
                new CourseService.BundledLine(offer, "编程机器人探索套装", "标准套装（1 台 + 数字课程）"));
        assertThat(service.grantBundled(ACCOUNT, orderId, "MO1", lines, NOW)).isEqualTo(1);

        when(mapper.findLiveEnrollments(ACCOUNT, FLY)).thenReturn(List.of(enrollment("ACTIVE", "PURCHASE", AT, null)));
        assertThat(service.grantBundled(ACCOUNT, orderId, "MO1", lines, NOW)).isZero();
    }

    // 2026-12-02：商品订单全额退完，随它开通、还开通着的赠课收回；再告诉一次没有变化。
    @Test
    void aFullyRefundedMallOrderRevokesItsOpenBundledCourses() {
        UUID orderId = UUID.randomUUID();
        EnrollmentRow bundle = enrollment("ACTIVE", "BUNDLE", AT, null);
        when(mapper.lockActiveBundles(orderId)).thenReturn(List.of(bundle), List.of());
        when(mapper.revoke(bundle.id(), AT.plusDays(3))).thenReturn(1);

        assertThat(service.revokeBundled(orderId, AT.plusDays(3).toInstant())).isEqualTo(1);
        assertThat(service.revokeBundled(orderId, AT.plusDays(3).toInstant())).isZero();
        assertThat(service.revokeBundled(null, NOW)).isZero();

        verify(mapper).insertEvent(bundle.id(), "BUNDLE_REVOKED", null, AT.plusDays(3));
        verify(mapper, times(1)).revoke(any(), any());
    }

    // ---- 学习、退款 ----

    @Test
    void aLessonIsLearnedOnlyAfterItWasPlayedAndAPaidLessonEndsTheRefund() {
        EnrollmentRow active = enrollment("ACTIVE", "PURCHASE", AT.minusDays(1), null);
        when(mapper.lockEnrollment(ACCOUNT, active.id())).thenReturn(active);
        when(mapper.findProgress(anyCollection())).thenReturn(List.of());
        refused(() -> service.complete(ACCOUNT, active.id(), TRIAL), Error.LESSON_NOT_STARTED);

        EnrollmentRow started = withStarted(active, AT);
        when(mapper.findEnrollment(ACCOUNT, active.id())).thenReturn(started);
        CoursePlaybackView playback = service.playback(ACCOUNT, active.id(), PAID_LESSON);

        verify(mapper).recordPlayback(active.id(), PAID_LESSON, AT);
        verify(mapper).markStarted(active.id(), AT);
        assertThat(playback.refundability().blockedReason()).isEqualTo(CourseRefundBlock.STARTED);
        assertThat(playback.playUrl()).isEqualTo("https://cdn.example.com/2.mp4");

        service.playback(ACCOUNT, active.id(), TRIAL);
        verify(mapper).markStarted(eq(active.id()), any());
    }

    @Test
    void refundsAreOnlineOnlyForAPurchaseWithinSevenDaysBeforeLearning() {
        assertThat(CourseService.refundability(enrollment("ACTIVE", "BUNDLE", AT, null), AT).blockedReason())
                .isEqualTo(CourseRefundBlock.BUNDLED);
        assertThat(CourseService.refundability(enrollment("ACTIVE", "PURCHASE", AT.minusDays(8), null), AT).blockedReason())
                .isEqualTo(CourseRefundBlock.WINDOW_PASSED);
        assertThat(CourseService.refundability(withStarted(enrollment("ACTIVE", "PURCHASE", AT, null), AT), AT)
                .blockedReason()).isEqualTo(CourseRefundBlock.STARTED);
        assertThat(CourseService.refundability(enrollment("PENDING_PAYMENT", "PURCHASE", null, null), AT).blockedReason())
                .isEqualTo(CourseRefundBlock.NOT_ACTIVE);
        CourseRefundabilityView open = CourseService.refundability(enrollment("ACTIVE", "PURCHASE", AT.minusDays(6), null), AT);
        assertThat(open.refundable()).isTrue();
        assertThat(open.deadline()).isEqualTo(AT.plusDays(1));
        // 有效期过了读成已过期，也不能退。
        EnrollmentRow expired = enrollment("ACTIVE", "PURCHASE", AT.minusDays(3), AT.minusSeconds(1));
        assertThat(CourseService.status(expired, AT)).isEqualTo(CourseEnrollmentStatus.EXPIRED);
        assertThat(CourseService.refundability(expired, AT).blockedReason()).isEqualTo(CourseRefundBlock.NOT_ACTIVE);
    }

    @Test
    void theNextLessonIsTheFirstNotLearnedAfterTheLastPlayed() {
        List<LessonRow> lessons = List.of(lesson(TRIAL, true, 1), lesson(PAID_LESSON, false, 2));
        UUID enrollmentId = UUID.randomUUID();
        assertThat(CourseService.resume(lessons, List.of()).lessonId()).isEqualTo(TRIAL);
        assertThat(CourseService.resume(lessons, List.of(new ProgressRow(enrollmentId, TRIAL, AT, AT, AT))).no()).isEqualTo(2);
        assertThat(CourseService.resume(lessons, List.of(
                new ProgressRow(enrollmentId, TRIAL, AT, AT, AT),
                new ProgressRow(enrollmentId, PAID_LESSON, AT, AT, AT.plusMinutes(1))))).isNull();
    }

    // ---- 工具 ----

    private static void refused(Runnable call, Error error) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(CourseException.class,
                exception -> assertThat(exception.error()).isEqualTo(error));
    }

    @Test
    void draftRemovalChecksTheDisplayedVersionAndAuditsOnlySuccessfulWrites() {
        CourseOpsMapper writes = mock(CourseOpsMapper.class);
        CourseOpsService operations = new CourseOpsService(mapper, writes, organizations, payments,
                Clock.fixed(NOW, ZoneOffset.UTC));
        Operator operator = new Operator(ACCOUNT, "课程运营");
        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, null, "DRAFT"));

        assertThatThrownBy(() -> operations.deleteDraft(FLY, 0, operator))
                .isInstanceOfSatisfying(OpsException.class, ex -> assertThat(ex.error()).isEqualTo(CourseOpsError.VERSION_CONFLICT));
        verify(writes, never()).deleteDraft(any(), anyInt(), any());
        assertThatThrownBy(() -> operations.deleteDraft(FLY, 1, operator))
                .isInstanceOfSatisfying(OpsException.class, ex -> assertThat(ex.error()).isEqualTo(CourseOpsError.NOT_DELETABLE));
        verify(writes, never()).insertChange(any(), any(), any(), any(), any(), any());

        when(writes.deleteDraft(FLY, 1, AT)).thenReturn(1);
        operations.deleteDraft(FLY, 1, operator);
        verify(writes).insertChange(eq(FLY), eq("DELETE"), eq("删除课程草稿“无人机飞行原理 线上课”"), eq(ACCOUNT), eq("课程运营"), eq(AT));

        when(mapper.lockCourse(FLY)).thenReturn(online(FLY, 19900L, "UNLISTED"));
        when(writes.deleteDraft(FLY, 1, AT)).thenReturn(1);
        operations.deleteDraft(FLY, 1, operator);
        verify(writes).insertChange(eq(FLY), eq("DELETE"), eq("删除课程“无人机飞行原理 线上课”"), eq(ACCOUNT), eq("课程运营"), eq(AT));
    }

    @Test
    void historicalEnrollmentsRemainReadableAfterSoftDelete() {
        EnrollmentRow expired = enrollment("EXPIRED", "PURCHASE", AT.minusDays(400), AT.minusDays(35));
        when(mapper.findEnrollment(ACCOUNT, expired.id())).thenReturn(expired);
        when(mapper.findCourse(FLY)).thenReturn(null);
        when(mapper.findCourseAny(FLY)).thenReturn(online(FLY, 19900L, "UNLISTED"));

        CourseEnrollmentView detail = service.enrollment(ACCOUNT, expired.id());
        assertThat(detail.title()).isEqualTo("无人机飞行原理 线上课");
        assertThat(detail.status()).isEqualTo(CourseEnrollmentStatus.EXPIRED);
    }

    private static CourseRow online(UUID id, Long price, String status) {
        return online(id, price, status, null);
    }

    private static CourseRow online(UUID id, Long price, String status, UUID trialEntry) {
        return new CourseRow(id, ORG, "ONLINE", "DRONE", "无人机飞行原理 线上课", "从升力到航线规划", null, "[]", price, 365,
                null, null, null, "[]", "[]", "[]", trialEntry, null, null, 30, status, AT, 1, AT, AT);
    }

    private static CourseRow offline(UUID id, UUID activityId) {
        return new CourseRow(id, ORG, "OFFLINE", "ROBOT", "线下班", null, null, "[]", null, null, null, null, null, "[]",
                "[]", "[]", null, activityId, "按场次", 20, "LISTED", AT, 1, AT, AT);
    }

    private static LessonRow lesson(UUID id, boolean trial, int no) {
        return new LessonRow(id, FLY, CHAPTER, "第 1 章", 1, "第 " + no + " 课", 900, trial,
                "https://cdn.example.com/" + no + ".mp4", no);
    }

    private static EnrollmentRow enrollment(String status, String source, OffsetDateTime paidAt, OffsetDateTime expiresAt) {
        boolean bundle = "BUNDLE".equals(source);
        return new EnrollmentRow(UUID.randomUUID(), ACCOUNT, FLY, source, status, bundle ? 0 : 19900,
                bundle ? null : TRADE_ORDER, null, bundle ? null : paidAt, paidAt, expiresAt, null, null, null, null,
                bundle ? UUID.randomUUID() : null, bundle ? "MO1" : null, bundle ? "套装" : null, bundle ? "标准套装" : null,
                0, AT);
    }

    private static EnrollmentRow withStarted(EnrollmentRow row, OffsetDateTime startedAt) {
        return new EnrollmentRow(row.id(), row.accountId(), row.courseId(), row.source(), row.status(), row.amountMinor(),
                row.tradeOrderId(), row.payBefore(), row.paidAt(), row.activatedAt(), row.expiresAt(), startedAt,
                row.refundId(), row.refundAmountMinor(), row.refundedAt(), row.bundleOrderId(), row.bundleOrderNo(),
                row.bundleProductName(), row.bundleSkuName(), row.version() + 1, row.createdAt());
    }
}
