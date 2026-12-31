package com.lowaltitude.inspection.content.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;

import com.lowaltitude.inspection.content.application.ContentException.Error;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper.ReviewTask;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper.SubmissionRow;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper.SubmissionWrite;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.springframework.transaction.annotation.Transactional;

/**
 * 用户发布视频，先审后发（1.6.0，契约 contracts/openapi-content.yaml 和 contracts/openapi-ops-video-review.yaml）。
 *
 * <ul>
 *   <li>用户（任何登录账号）：先把 MP4 和可选的封面传到素材存储，再提交投稿（标题 ≤ 40 字、简介 ≤ 200 字、3 秒到 5 分钟、
 *       城市）。标题和简介过关键词过滤；同一账号最多 {@value #MAX_PENDING} 条待审核；带幂等键。投稿只收本平台素材存储的地址。</li>
 *   <li>“我的发布”：看自己的投稿和审核结果；可以删掉任何一条，已发布的随之下线。</li>
 *   <li>自动审核明确通过后直接发布。风险和无法判断的投稿交运营通过或退回（写原因）；
 *       已通过的可以下线。通过前视频不会出现在 App 上。</li>
 * </ul>
 */
public class ContentVideoSubmissionService {

    static final int MAX_TITLE = 40;
    static final int MAX_CAPTION = 200;
    static final int MIN_SECONDS = 3;
    static final int MAX_SECONDS = 300;
    static final int MAX_PENDING = 5;
    static final int AUTO_REVIEW_MINUTES = 15;
    static final int MAX_REASON = 200;
    static final int MAX_PAGE_SIZE = 50;

    private final ContentVideoSubmissionMapper mapper;
    private final ContentPorts.Profiles profiles;
    private final ContentPorts.UploadedMedia media;
    private final ContentTextFilter filter;
    private final Clock clock;
    private final boolean autoReviewEnabled;

    ContentVideoSubmissionService(
            ContentVideoSubmissionMapper mapper,
            ContentPorts.Profiles profiles,
            ContentPorts.UploadedMedia media,
            ContentTextFilter filter,
            Clock clock,
            boolean autoReviewEnabled
    ) {
        this.mapper = mapper;
        this.profiles = profiles;
        this.media = media;
        this.filter = filter;
        this.clock = clock;
        this.autoReviewEnabled = autoReviewEnabled;
    }

    /** 投稿要填的：城市、标题、简介（可空）、视频地址、封面地址（可空）、时长秒数、画面方向。 */
    public record SubmissionDraft(String cityCode, String title, String caption, String videoUrl, String coverUrl,
                                  Integer durationSeconds, String orientation) {
    }

    // ---- 用户 ----

    @Transactional
    public ContentVideoSubmitted submit(ContentActor actor, UUID idempotencyKey, SubmissionDraft draft) {
        UUID accountId = requireAccount(actor);
        if (idempotencyKey == null || draft == null) {
            throw new IllegalArgumentException("submission is invalid");
        }
        String city = ContentReadService.requireCity(draft.cityCode());
        String title = text(draft.title(), MAX_TITLE, true);
        String caption = text(draft.caption(), MAX_CAPTION, false);
        String videoUrl = uploaded(draft.videoUrl(), true, true);
        String coverUrl = uploaded(draft.coverUrl(), false, false);
        int seconds = draft.durationSeconds() == null ? 0 : draft.durationSeconds();
        if (seconds < MIN_SECONDS || seconds > MAX_SECONDS) {
            throw new IllegalArgumentException("duration is invalid");
        }
        ContentVideoOrientation orientation = orientation(draft.orientation());
        SubmissionWrite write = new SubmissionWrite(UUID.randomUUID(), accountId, idempotencyKey, city, title, caption,
                videoUrl, coverUrl, seconds, orientation.name());

        mapper.lockSubmitter(accountId);
        SubmissionRow existing = mapper.findByKey(accountId, idempotencyKey);
        if (existing != null) {
            if ("WITHDRAWN".equals(existing.status()) || !sameRequest(existing, write)) {
                throw new ContentException(Error.IDEMPOTENCY_CONFLICT);
            }
            return new ContentVideoSubmitted(view(existing), false);
        }
        if (mapper.countPending(accountId) >= MAX_PENDING) {
            throw new ContentException(Error.SUBMISSION_TOO_MANY);
        }
        boolean flagged = filter.blocks(title) || (caption != null && filter.blocks(caption));
        String manualReason = flagged ? "RISK" : (autoReviewEnabled ? null : "UNAVAILABLE");
        mapper.insert(write, now(), manualReason);
        return new ContentVideoSubmitted(view(mapper.findByKey(accountId, idempotencyKey)), true);
    }

    @Transactional(readOnly = true)
    public ContentVideoSubmissionPageView mine(ContentActor actor, int page, int size) {
        UUID accountId = requireAccount(actor);
        requirePage(page, size);
        long total = mapper.countMine(accountId);
        List<ContentVideoSubmissionView> items = mapper.findMine(accountId, size, (page - 1) * size).stream()
                .map(ContentVideoSubmissionService::view)
                .toList();
        return new ContentVideoSubmissionPageView(page, size, total, (long) page * size < total, items);
    }

    /** 删掉自己的一条投稿：待审核的不再审，已发布的下线。别人的、已经删掉的都是 404。 */
    @Transactional
    public ContentVideoSubmissionView withdraw(ContentActor actor, UUID submissionId) {
        UUID accountId = requireAccount(actor);
        SubmissionRow row = submissionId == null ? null : mapper.lock(submissionId);
        if (row == null || !accountId.equals(row.accountId()) || "WITHDRAWN".equals(row.status())) {
            throw new ContentNotFoundException();
        }
        OffsetDateTime now = now();
        if ("APPROVED".equals(row.status())) {
            mapper.offlineVideo(row.videoId(), now);
        }
        mapper.withdraw(row.id(), now);
        return view(row);
    }

    /** 只接受当前领取者的结果。撤回、重复回写、租约被接管均不能再创建作品。 */
    @Transactional
    public void finishAutoReview(ReviewTask task, UUID claimId, VideoAutoReview.Result result) {
        SubmissionRow row = mapper.lockClaim(task.id(), claimId);
        if (row == null) {
            return;
        }
        OffsetDateTime at = now();
        if (!at.isBefore(row.createdAt().plusMinutes(AUTO_REVIEW_MINUTES))) {
            mapper.toManual(row.id(), "TIMEOUT", at);
        } else if (result != null && result.decision() == VideoAutoReview.Decision.PASS) {
            publish(row, null, at);
        } else if (result != null && result.decision() == VideoAutoReview.Decision.WAIT
                && result.taskId() != null && !result.taskId().isBlank() && result.taskId().length() <= 128
                && (task.taskId() == null || task.taskId().equals(result.taskId()))) {
            mapper.waitForResult(row.id(), result.taskId(), at.plusSeconds(30), at);
        } else {
            boolean risky = result != null && result.decision() == VideoAutoReview.Decision.REVIEW;
            mapper.toManual(row.id(), risky ? "RISK" : "UNAVAILABLE", at);
        }
    }

    // ---- 平台运营审核 ----

    public long pendingForReview() {
        return mapper.countAllPending();
    }

    @Transactional(readOnly = true)
    public OpsVideoSubmissionPageView reviewList(String status, UUID articleId, int page, int size) {
        requirePage(page, size);
        String code = status == null || status.isBlank() ? null
                : ContentReadService.parse(ContentVideoSubmissionStatus.class, status).name();
        long total = mapper.countForReview(code, articleId);
        List<OpsVideoSubmissionView> items = mapper.findForReview(code, articleId, size, (page - 1) * size).stream()
                .map(this::opsView)
                .toList();
        return new OpsVideoSubmissionPageView(page, size, total, (long) page * size < total, pendingForReview(),
                items);
    }

    /** 通过：生成一条已发布的视频（作者是投稿人，署名打码），投稿记下审核人和视频。 */
    @Transactional
    public OpsVideoSubmissionView approve(UUID submissionId, UUID reviewerId) {
        SubmissionRow row = lockFor(submissionId, "PENDING");
        publish(row, Objects.requireNonNull(reviewerId), now());
        return opsView(mapper.lock(row.id()));
    }

    private void publish(SubmissionRow row, UUID reviewerId, OffsetDateTime now) {
        UUID videoId = UUID.randomUUID();
        String authorName = ContentVideoService.maskedName(profiles.displayName(row.accountId()).orElse(null));
        mapper.insertVideo(videoId, row, authorName, now);
        mapper.review(row.id(), "APPROVED", null, reviewerId, videoId, now);
    }

    /** 退回：写原因（1–200 字），用户在“我的发布”里看到。 */
    @Transactional
    public OpsVideoSubmissionView reject(UUID submissionId, String reason, UUID reviewerId) {
        String why = text(reason, MAX_REASON, true);
        SubmissionRow row = lockFor(submissionId, "PENDING");
        mapper.review(row.id(), "REJECTED", why, Objects.requireNonNull(reviewerId), null, now());
        return opsView(mapper.lock(row.id()));
    }

    /** 下线已通过的：App 上不再显示，投稿标为“已下线”。 */
    @Transactional
    public OpsVideoSubmissionView remove(UUID submissionId, UUID reviewerId) {
        SubmissionRow row = lockFor(submissionId, "APPROVED");
        OffsetDateTime now = now();
        mapper.offlineVideo(row.videoId(), now);
        mapper.review(row.id(), "REMOVED", null, Objects.requireNonNull(reviewerId), row.videoId(), now);
        return opsView(mapper.lock(row.id()));
    }

    // ---- 内部 ----

    private SubmissionRow lockFor(UUID submissionId, String status) {
        SubmissionRow row = submissionId == null ? null : mapper.lock(submissionId);
        if (row == null || "WITHDRAWN".equals(row.status())) {
            throw new OpsException(ContentVideoReviewError.NOT_FOUND);
        }
        if (!status.equals(row.status()) || ("PENDING".equals(status) && !"MANUAL".equals(row.reviewMode()))) {
            throw new OpsException(ContentVideoReviewError.STATUS_CONFLICT);
        }
        return row;
    }

    private String uploaded(String url, boolean video, boolean required) {
        String value = url == null ? "" : url.trim();
        if (value.isEmpty()) {
            if (required) {
                throw new IllegalArgumentException("video url is required");
            }
            return null;
        }
        if (value.length() > 500 || !media.isUploaded(value, video)) {
            throw new IllegalArgumentException("media url is not an upload");
        }
        return value;
    }

    static String text(String value, int max, boolean required) {
        String trimmed = value == null ? "" : value.strip();
        if (trimmed.isEmpty()) {
            if (required) {
                throw new IllegalArgumentException("text is required");
            }
            return null;
        }
        if (trimmed.codePointCount(0, trimmed.length()) > max
                || trimmed.chars().anyMatch(c -> Character.isISOControl(c) && c != '\n')) {
            throw new IllegalArgumentException("text is invalid");
        }
        return trimmed;
    }

    private static ContentVideoOrientation orientation(String value) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("orientation is required");
        }
        try {
            return ContentVideoOrientation.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException unknown) {
            throw new IllegalArgumentException("orientation is invalid", unknown);
        }
    }

    private static boolean sameRequest(SubmissionRow row, SubmissionWrite write) {
        return row.cityCode().equals(write.cityCode()) && row.title().equals(write.title())
                && Objects.equals(row.caption(), write.caption()) && row.videoUrl().equals(write.videoUrl())
                && Objects.equals(row.coverUrl(), write.coverUrl())
                && row.durationSeconds() == write.durationSeconds() && row.orientation().equals(write.orientation());
    }

    static void requirePage(int page, int size) {
        if (page < 1 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("page is invalid");
        }
    }

    static UUID requireAccount(ContentActor actor) {
        if (actor == null || actor.accountId() == null) {
            throw new ContentException(Error.UNAUTHORIZED);
        }
        return actor.accountId();
    }

    static ContentVideoSubmissionView view(SubmissionRow row) {
        return new ContentVideoSubmissionView(row.id(), publicStatus(row.status()), row.reviewMode(), row.cityCode(),
                row.title(), row.caption(), ContentReadService.secureMedia(row.coverUrl(), row.title()), row.durationSeconds(),
                ContentVideoOrientation.valueOf(row.orientation()), row.rejectReason(), row.videoId(), row.createdAt(),
                row.reviewedAt());
    }

    private OpsVideoSubmissionView opsView(SubmissionRow row) {
        return new OpsVideoSubmissionView(row.id(), publicStatus(row.status()), row.reviewMode(), row.reviewReason(),
                row.accountId(), profiles.displayName(row.accountId()).orElse(null), row.cityCode(), row.title(), row.caption(),
                row.videoUrl(), row.coverUrl(), row.durationSeconds(), ContentVideoOrientation.valueOf(row.orientation()),
                row.rejectReason(), row.videoId(), row.createdAt(), row.reviewedAt());
    }

    /** 删掉的只在删的那一刻回给用户一次，状态按删之前的给。 */
    private static ContentVideoSubmissionStatus publicStatus(String status) {
        return ContentVideoSubmissionStatus.valueOf(status);
    }

    private OffsetDateTime now() {
        return OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
    }
}
