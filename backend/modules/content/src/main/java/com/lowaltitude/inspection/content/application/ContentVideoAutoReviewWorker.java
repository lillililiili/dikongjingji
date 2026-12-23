package com.lowaltitude.inspection.content.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper.ReviewTask;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** 云端请求在数据库事务外执行，独立线程避免阻塞订单等定时任务。 */
final class ContentVideoAutoReviewWorker implements AutoCloseable {
    private static final Logger LOG = LoggerFactory.getLogger(ContentVideoAutoReviewWorker.class);
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor(
            Thread.ofPlatform().daemon().name("content-video-review").factory());
    private final ContentVideoSubmissionMapper mapper;
    private final ContentVideoSubmissionService submissions;
    private final Optional<VideoAutoReview> provider;
    private final Clock clock;

    ContentVideoAutoReviewWorker(ContentVideoSubmissionMapper mapper, ContentVideoSubmissionService submissions,
                                 Optional<VideoAutoReview> provider, Clock clock) {
        this.mapper = mapper;
        this.submissions = submissions;
        this.provider = provider;
        this.clock = clock;
    }

    public void start() {
        worker.scheduleWithFixedDelay(this::poll, 2, 2, TimeUnit.SECONDS);
    }

    void poll() {
        try {
            for (int i = 0; i < 10 && !worker.isShutdown(); i++) {
                UUID claim = UUID.randomUUID();
                OffsetDateTime now = OffsetDateTime.now(clock);
                ReviewTask task = mapper.claim(claim, now, now.plusMinutes(1));
                if (task == null) {
                    return;
                }
                VideoAutoReview.Result result = null;
                if (provider.isPresent() && now.isBefore(task.createdAt()
                        .plusMinutes(ContentVideoSubmissionService.AUTO_REVIEW_MINUTES))) {
                    result = inspect(provider.get(), task);
                }
                submissions.finishAutoReview(task, claim, result);
            }
        } catch (RuntimeException error) {
            // 领取或回写失败不终止定时任务。租约到期后可再处理，日志不记录投稿内容或云端响应。
            LOG.warn("视频自动审核任务处理失败，将重试 ({})", error.getClass().getSimpleName());
        }
    }

    private VideoAutoReview.Result inspect(VideoAutoReview review, ReviewTask task) {
        try {
            return review.inspect(new VideoAutoReview.Item(task.id(), task.title(), task.caption(),
                    task.videoUrl(), task.coverUrl(), task.taskId()));
        } catch (RuntimeException unavailable) {
            LOG.warn("视频自动审核不可用，投稿 {} 转人工 ({})", task.id(), unavailable.getClass().getSimpleName());
            return null;
        }
    }

    @Override
    public void close() {
        worker.shutdownNow();
    }
}
