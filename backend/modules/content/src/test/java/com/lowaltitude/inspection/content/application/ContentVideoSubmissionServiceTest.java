package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.content.application.ContentException.Error;
import com.lowaltitude.inspection.content.application.ContentVideoSubmissionService.SubmissionDraft;
import com.lowaltitude.inspection.content.infrastructure.ContentWordListFilter;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper.ReviewTask;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper.SubmissionRow;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper.SubmissionWrite;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * 用户发布视频、先审后发（1.6.0）的规则：投稿的校验、过滤、条数上限和幂等；“我的发布”和删除；审核的通过、退回、下线和状态。
 * mapper 用桩，SQL 文本由 ContentVideoSubmissionMapperContractTest 检查。
 */
class ContentVideoSubmissionServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-15T02:00:00Z");
    private static final OffsetDateTime NOW_UTC = OffsetDateTime.ofInstant(NOW, ZoneOffset.UTC);
    private static final UUID USER = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID OTHER = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final UUID REVIEWER = UUID.fromString("33333333-3333-3333-3333-333333333333");
    private static final UUID KEY = UUID.fromString("44444444-4444-4444-4444-444444444444");
    private static final UUID SUBMISSION = UUID.fromString("55555555-5555-5555-5555-555555555555");
    private static final UUID VIDEO = UUID.fromString("66666666-6666-6666-6666-666666666666");
    private static final String VIDEO_URL = "https://media.example.com/ops-media/0b7c1c2e-1111-4a3b-9c1d-000000000001.mp4";
    private static final String COVER_URL = "https://media.example.com/ops-media/0b7c1c2e-1111-4a3b-9c1d-000000000002.jpg";

    private final ContentVideoSubmissionMapper mapper = mock(ContentVideoSubmissionMapper.class);
    private final ContentPorts.Profiles profiles = mock(ContentPorts.Profiles.class);
    private final ContentPorts.UploadedMedia media = (url, video) ->
            video ? url.equals(VIDEO_URL) : url.equals(COVER_URL);
    private final ContentVideoSubmissionService service = new ContentVideoSubmissionService(mapper, profiles, media,
            new ContentWordListFilter(), Clock.fixed(NOW, ZoneOffset.UTC), false);
    private final ContentActor user = ContentActor.customer(USER);

    @BeforeEach
    void setUp() {
        when(profiles.displayName(USER)).thenReturn(Optional.of("王小明"));
    }

    // ---- 投稿 ----

    @Test
    void aSubmissionWaitsForReviewWithOnlyUploadedMedia() {
        when(mapper.findByKey(USER, KEY)).thenReturn(null, row("PENDING", null, null));

        ContentVideoSubmitted submitted = service.submit(user, KEY, draft(" 我家的扫地机器人 ", " 看它怎么绕开拖鞋 "));

        assertThat(submitted.created()).isTrue();
        assertThat(submitted.submission().status()).isEqualTo(ContentVideoSubmissionStatus.PENDING);
        ArgumentCaptor<SubmissionWrite> write = ArgumentCaptor.forClass(SubmissionWrite.class);
        verify(mapper).lockSubmitter(USER);
        verify(mapper).insert(write.capture(), eq(NOW_UTC), eq("UNAVAILABLE"));
        assertThat(write.getValue().title()).isEqualTo("我家的扫地机器人");
        assertThat(write.getValue().caption()).isEqualTo("看它怎么绕开拖鞋");
        assertThat(write.getValue().videoUrl()).isEqualTo(VIDEO_URL);
        assertThat(write.getValue().coverUrl()).isEqualTo(COVER_URL);
        assertThat(write.getValue().orientation()).isEqualTo("PORTRAIT");
    }

    @Test
    void submissionsAreCheckedBeforeAnythingIsWritten() {
        assertInvalid(() -> service.submit(user, KEY, new SubmissionDraft("370500", "标题", null,
                "https://evil.example.com/a.mp4", null, 30, "PORTRAIT")));
        assertInvalid(() -> service.submit(user, KEY, new SubmissionDraft("370500", "标题", null, VIDEO_URL,
                VIDEO_URL, 30, "PORTRAIT")));
        assertInvalid(() -> service.submit(user, KEY, new SubmissionDraft("370500", " ", null, VIDEO_URL, null, 30,
                "PORTRAIT")));
        assertInvalid(() -> service.submit(user, KEY, new SubmissionDraft("370500", "一".repeat(41), null, VIDEO_URL,
                null, 30, "PORTRAIT")));
        assertInvalid(() -> service.submit(user, KEY, new SubmissionDraft("370500", "标题", null, VIDEO_URL, null, 2,
                "PORTRAIT")));
        assertInvalid(() -> service.submit(user, KEY, new SubmissionDraft("370500", "标题", null, VIDEO_URL, null, 301,
                "PORTRAIT")));
        assertInvalid(() -> service.submit(user, KEY, new SubmissionDraft("370500", "标题", null, VIDEO_URL, null, 30,
                "SQUARE")));
        assertInvalid(() -> service.submit(user, KEY, new SubmissionDraft("dongying", "标题", null, VIDEO_URL, null, 30,
                "PORTRAIT")));
        assertInvalid(() -> service.submit(user, null, draft("标题", null)));
        assertThatThrownBy(() -> service.submit(null, KEY, draft("标题", null))).isInstanceOf(ContentException.class)
                .extracting("error").isEqualTo(Error.UNAUTHORIZED);
        verify(mapper, never()).insert(any(), any(), any());
    }

    @Test
    void blockedWordsNeedHumanReviewEvenWithAutoReviewEnabled() {
        when(mapper.findByKey(USER, KEY)).thenReturn(null, row("PENDING", null, null));
        var enabled = new ContentVideoSubmissionService(mapper, profiles, media, new ContentWordListFilter(),
                Clock.fixed(NOW, ZoneOffset.UTC), true);
        enabled.submit(user, KEY, draft("加微信领红包", null));
        verify(mapper).insert(any(), eq(NOW_UTC), eq("RISK"));
    }

    @Test
    void tooManyPendingAreRefused() {
        when(mapper.countPending(USER)).thenReturn((long) ContentVideoSubmissionService.MAX_PENDING);
        assertThatThrownBy(() -> service.submit(user, KEY, draft("标题", null)))
                .isInstanceOf(ContentException.class).extracting("error").isEqualTo(Error.SUBMISSION_TOO_MANY);
        verify(mapper, never()).insert(any(), any(), any());
    }

    @Test
    void theSameKeyReplaysTheFirstSubmissionAndRefusesADifferentOne() {
        when(mapper.findByKey(USER, KEY)).thenReturn(row("PENDING", null, null));

        ContentVideoSubmitted replay = service.submit(user, KEY, draft("我家的扫地机器人", "看它怎么绕开拖鞋"));
        assertThat(replay.created()).isFalse();
        assertThat(replay.submission().submissionId()).isEqualTo(SUBMISSION);
        assertThatThrownBy(() -> service.submit(user, KEY, draft("另一个标题", null)))
                .isInstanceOf(ContentException.class).extracting("error").isEqualTo(Error.IDEMPOTENCY_CONFLICT);
        when(mapper.findByKey(USER, KEY)).thenReturn(row("WITHDRAWN", null, null));
        assertThatThrownBy(() -> service.submit(user, KEY, draft("我家的扫地机器人", "看它怎么绕开拖鞋")))
                .isInstanceOf(ContentException.class).extracting("error").isEqualTo(Error.IDEMPOTENCY_CONFLICT);
        verify(mapper, never()).insert(any(), any(), any());
    }

    // ---- 我的发布 ----

    @Test
    void myListShowsResultsAndDeletingTakesAPublishedVideoOffline() {
        when(mapper.countMine(USER)).thenReturn(21L);
        when(mapper.findMine(USER, 20, 0)).thenReturn(List.of(row("REJECTED", "画面里有车牌", null)));

        ContentVideoSubmissionPageView page = service.mine(user, 1, 20);
        assertThat(page.hasMore()).isTrue();
        assertThat(page.items().get(0).rejectReason()).isEqualTo("画面里有车牌");
        assertThat(page.items().get(0).coverImage()).isEqualTo(new ContentMediaView(COVER_URL, "我家的扫地机器人"));

        when(mapper.lock(SUBMISSION)).thenReturn(row("APPROVED", null, VIDEO));
        assertThat(service.withdraw(user, SUBMISSION).status()).isEqualTo(ContentVideoSubmissionStatus.APPROVED);
        verify(mapper).offlineVideo(VIDEO, NOW_UTC);
        verify(mapper).withdraw(SUBMISSION, NOW_UTC);

        assertNotFound(() -> service.withdraw(ContentActor.customer(OTHER), SUBMISSION));
        when(mapper.lock(SUBMISSION)).thenReturn(row("WITHDRAWN", null, null));
        assertNotFound(() -> service.withdraw(user, SUBMISSION));
        assertInvalid(() -> service.mine(user, 1, ContentVideoSubmissionService.MAX_PAGE_SIZE + 1));
    }

    // ---- 审核 ----

    @Test
    void onlyAnOwnedPassPublishesAndAnOperatorCannotRaceTheMachine() {
        SubmissionRow automatic = automatic(NOW_UTC);
        when(mapper.lock(SUBMISSION)).thenReturn(automatic);
        assertConflict(() -> service.approve(SUBMISSION, REVIEWER));
        assertConflict(() -> service.reject(SUBMISSION, "退回", REVIEWER));
        when(mapper.lockClaim(SUBMISSION, KEY)).thenReturn(automatic).thenReturn(null);
        var result = new VideoAutoReview.Result(VideoAutoReview.Decision.PASS, null);
        service.finishAutoReview(task("cloud"), OTHER, result);
        verify(mapper, never()).insertVideo(any(), any(), anyString(), any());
        service.finishAutoReview(task("cloud"), KEY, result);
        service.finishAutoReview(task("cloud"), KEY, result);
        ArgumentCaptor<UUID> videoId = ArgumentCaptor.forClass(UUID.class);
        verify(mapper).insertVideo(videoId.capture(), eq(automatic), eq("王**"), eq(NOW_UTC));
        verify(mapper).review(SUBMISSION, "APPROVED", null, null, videoId.getValue(), NOW_UTC);
    }

    @Test
    void waitingTasksResumeByIdAndInvalidOrLateResultsCannotPublish() {
        when(mapper.lockClaim(SUBMISSION, KEY)).thenReturn(automatic(NOW_UTC), automatic(NOW_UTC),
                automatic(NOW_UTC), automatic(NOW_UTC.minusMinutes(15)));
        var wait = new VideoAutoReview.Result(VideoAutoReview.Decision.WAIT, "cloud");
        service.finishAutoReview(task(null), KEY, wait);
        verify(mapper).waitForResult(SUBMISSION, "cloud", NOW_UTC.plusSeconds(30), NOW_UTC);
        service.finishAutoReview(task("other"), KEY, wait);
        verify(mapper).toManual(SUBMISSION, "UNAVAILABLE", NOW_UTC);
        service.finishAutoReview(task("cloud"), KEY, new VideoAutoReview.Result(VideoAutoReview.Decision.REVIEW, null));
        verify(mapper).toManual(SUBMISSION, "RISK", NOW_UTC);
        service.finishAutoReview(task("cloud"), KEY, new VideoAutoReview.Result(VideoAutoReview.Decision.PASS, null));
        verify(mapper).toManual(SUBMISSION, "TIMEOUT", NOW_UTC);
        verify(mapper, never()).insertVideo(any(), any(), anyString(), any());
    }

    @Test
    void failedProviderAndDisabledProviderSendClaimedWorkToManualReview() {
        Clock fixed = Clock.fixed(NOW, ZoneOffset.UTC);
        VideoAutoReview failed = item -> { throw new IllegalStateException(); };
        for (Optional<VideoAutoReview> provider : List.of(Optional.of(failed), Optional.<VideoAutoReview>empty())) {
            var workerMapper = mock(ContentVideoSubmissionMapper.class);
            var submissions = new ContentVideoSubmissionService(workerMapper, profiles, media,
                    new ContentWordListFilter(), fixed, provider.isPresent());
            when(workerMapper.claim(any(), eq(NOW_UTC), eq(NOW_UTC.plusMinutes(1)))).thenReturn(task("cloud")).thenReturn(null);
            when(workerMapper.lockClaim(eq(SUBMISSION), any())).thenReturn(automatic(NOW_UTC));
            try (var worker = new ContentVideoAutoReviewWorker(workerMapper, submissions, provider, fixed)) {
                worker.poll();
            }
            verify(workerMapper).toManual(SUBMISSION, "UNAVAILABLE", NOW_UTC);
            verify(workerMapper, never()).insertVideo(any(), any(), anyString(), any());
        }
    }

    private static ReviewTask task(String taskId) {
        return new ReviewTask(SUBMISSION, "我家的扫地机器人", null, VIDEO_URL, COVER_URL, taskId, NOW_UTC);
    }

    private static SubmissionRow automatic(OffsetDateTime submittedAt) {
        return new SubmissionRow(SUBMISSION, USER, KEY, "370500", "我家的扫地机器人", null, VIDEO_URL, COVER_URL,
                42, "PORTRAIT", "PENDING", null, null, submittedAt, null, "AUTO", null);
    }

    @Test
    void approvingPublishesAVideoUnderTheMaskedName() {
        when(mapper.lock(SUBMISSION)).thenReturn(row("PENDING", null, null), row("APPROVED", null, VIDEO));

        OpsVideoSubmissionView approved = service.approve(SUBMISSION, REVIEWER);

        ArgumentCaptor<UUID> videoId = ArgumentCaptor.forClass(UUID.class);
        verify(mapper).insertVideo(videoId.capture(), any(), eq("王**"), eq(NOW_UTC));
        verify(mapper).review(SUBMISSION, "APPROVED", null, REVIEWER, videoId.getValue(), NOW_UTC);
        assertThat(approved.status()).isEqualTo(ContentVideoSubmissionStatus.APPROVED);
        assertThat(approved.submitterName()).isEqualTo("王小明");
        assertThat(approved.videoUrl()).isEqualTo(VIDEO_URL);
    }

    @Test
    void rejectingNeedsAReasonAndOnlyPendingOnesCanBeReviewed() {
        when(mapper.lock(SUBMISSION)).thenReturn(row("PENDING", null, null), row("REJECTED", "画面里有车牌", null));
        assertInvalid(() -> service.reject(SUBMISSION, " ", REVIEWER));
        service.reject(SUBMISSION, " 画面里有车牌 ", REVIEWER);
        verify(mapper).review(SUBMISSION, "REJECTED", "画面里有车牌", REVIEWER, null, NOW_UTC);

        when(mapper.lock(SUBMISSION)).thenReturn(row("REJECTED", "画面里有车牌", null));
        assertConflict(() -> service.approve(SUBMISSION, REVIEWER));
        assertConflict(() -> service.remove(SUBMISSION, REVIEWER));
        when(mapper.lock(SUBMISSION)).thenReturn(row("WITHDRAWN", null, null));
        assertThatThrownBy(() -> service.approve(SUBMISSION, REVIEWER)).isInstanceOf(OpsException.class)
                .extracting("error").isEqualTo(ContentVideoReviewError.NOT_FOUND);
        verify(mapper, never()).insertVideo(any(), any(), anyString(), any());
    }

    @Test
    void removingTakesAnApprovedVideoOffline() {
        when(mapper.lock(SUBMISSION)).thenReturn(row("APPROVED", null, VIDEO), row("REMOVED", null, VIDEO));

        assertThat(service.remove(SUBMISSION, REVIEWER).status()).isEqualTo(ContentVideoSubmissionStatus.REMOVED);
        verify(mapper).offlineVideo(VIDEO, NOW_UTC);
        verify(mapper).review(SUBMISSION, "REMOVED", null, REVIEWER, VIDEO, NOW_UTC);
    }

    @Test
    void theReportedVideoIdAppliesToTheReviewCountAndRows() {
        UUID target = UUID.randomUUID();
        assertThat(service.reviewList(null, target, 2, 10).items()).isEmpty();
        verify(mapper).countForReview(null, target);
        verify(mapper).findForReview(null, target, 10, 10);
    }

    @Test
    void theReviewListPutsPendingFirstAndCountsThem() {
        when(mapper.countForReview("PENDING", null)).thenReturn(1L);
        when(mapper.countAllPending()).thenReturn(1L);
        when(mapper.findForReview("PENDING", null, 20, 0)).thenReturn(List.of(row("PENDING", null, null)));

        OpsVideoSubmissionPageView page = service.reviewList("pending", null, 1, 20);

        assertThat(page.pendingCount()).isEqualTo(1);
        assertThat(page.items()).extracting(OpsVideoSubmissionView::submissionId).containsExactly(SUBMISSION);
        assertInvalid(() -> service.reviewList("WITHDRAWN", null, 1, 20));
    }

    private static SubmissionDraft draft(String title, String caption) {
        return new SubmissionDraft("370500", title, caption, VIDEO_URL, COVER_URL, 42, "portrait");
    }

    private static SubmissionRow row(String status, String reason, UUID videoId) {
        return new SubmissionRow(SUBMISSION, USER, KEY, "370500", "我家的扫地机器人", "看它怎么绕开拖鞋", VIDEO_URL, COVER_URL,
                42, "PORTRAIT", status, reason, videoId, NOW_UTC, "PENDING".equals(status) ? null : NOW_UTC,
                "MANUAL", null);
    }

    private static void assertInvalid(ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOf(IllegalArgumentException.class);
    }

    private static void assertNotFound(ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOf(ContentNotFoundException.class);
    }

    private static void assertConflict(ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOf(OpsException.class).extracting("error")
                .isEqualTo(ContentVideoReviewError.STATUS_CONFLICT);
    }
}
