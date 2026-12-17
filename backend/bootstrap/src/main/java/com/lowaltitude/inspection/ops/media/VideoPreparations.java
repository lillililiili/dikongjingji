package com.lowaltitude.inspection.ops.media;

import static com.lowaltitude.inspection.ops.media.VideoProcessingError.VIDEO_BUSY;
import static com.lowaltitude.inspection.ops.media.VideoProcessingError.VIDEO_NOT_READY;
import static com.lowaltitude.inspection.ops.media.VideoProcessingError.VIDEO_TIMEOUT;
import static com.lowaltitude.inspection.ops.media.VideoProcessingError.VIDEO_UNAVAILABLE;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.common.OpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.media.OpsMediaService.OpsMediaContent;
import com.lowaltitude.inspection.ops.media.OpsMediaService.OpsMediaView;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.FileSystemResource;
import org.springframework.web.multipart.MultipartFile;

/** 单实例的短期预览区。源片不进入公开桶，只有本人点发布时才持久化处理结果。 */
public final class VideoPreparations implements AutoCloseable {
    private static final Logger LOG = LoggerFactory.getLogger(VideoPreparations.class);
    private static final Duration RETENTION = Duration.ofMinutes(30);
    private final Map<UUID, Job> jobs = new ConcurrentHashMap<>();
    private final ThreadPoolExecutor worker = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(2), Thread.ofPlatform().daemon().name("video-encoder").factory());
    private final ScheduledExecutorService cleaner = Executors.newSingleThreadScheduledExecutor(
            Thread.ofPlatform().daemon().name("video-cleanup").factory());
    private final OpsMediaService media;
    private final FfmpegVideoProcessor processor;

    VideoPreparations(OpsMediaService media, FfmpegVideoProcessor processor) {
        this.media = media;
        this.processor = processor;
        cleaner.scheduleWithFixedDelay(this::expire, 1, 1, TimeUnit.MINUTES);
    }

    public record View(UUID jobId, String status, String errorCode, Integer durationSeconds, String orientation,
                       boolean hasCover, String videoUrl, String coverUrl) { }

    public UUID start(UUID owner, MultipartFile file) throws IOException {
        if (!media.isSubmissionVideo(file)) throw new OpsException(OpsMediaService.SubmissionError.TYPE_UNSUPPORTED);
        Job job = reserve(owner);
        try {
            file.transferTo(job.dir.resolve("input.mov").toFile());
            worker.execute(job);
            return job.id;
        } catch (RejectedExecutionException busy) {
            job.dispose();
            throw new OpsException(VIDEO_BUSY);
        } catch (IOException | RuntimeException failure) {
            job.dispose();
            throw failure;
        }
    }

    private synchronized Job reserve(UUID owner) throws IOException {
        if (jobs.size() >= 10 || jobs.values().stream().filter(job -> job.owner.equals(owner)).count() >= 3
                || jobs.values().stream().anyMatch(job -> job.owner.equals(owner) && job.done.getCount() > 0)) {
            throw new OpsException(VIDEO_BUSY);
        }
        Job job = new Job(owner, Files.createTempDirectory("content-video-"));
        jobs.put(job.id, job);
        return job;
    }

    public View status(UUID owner, UUID id) {
        return require(owner, id).view();
    }

    /** 兼容旧版客户端的同步上传。 */
    public View await(UUID owner, UUID id) {
        Job job = require(owner, id);
        try {
            if (!job.done.await(280, TimeUnit.SECONDS)) throw new OpsException(VIDEO_TIMEOUT);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new OpsException(VIDEO_TIMEOUT);
        }
        return job.ready();
    }

    public OpsMediaContent asset(UUID owner, UUID id, String asset) {
        Job job = require(owner, id);
        View ready = job.ready();
        if ("cover.jpg".equals(asset) && ready.hasCover()) {
            return new OpsMediaContent("image/jpeg", new FileSystemResource(job.dir.resolve("cover.jpg")));
        }
        if ("preview.mp4".equals(asset)) {
            return new OpsMediaContent("video/mp4", new FileSystemResource(job.dir.resolve("preview.mp4")));
        }
        throw new OpsException(OpsMediaService.Error.NOT_FOUND);
    }

    public View save(UUID owner, UUID id, boolean includeCover) {
        return require(owner, id).save(includeCover);
    }

    public View cancel(UUID owner, UUID id) {
        Job job = require(owner, id);
        job.dispose();
        return job.view();
    }

    private Job require(UUID owner, UUID id) {
        Job job = jobs.get(id);
        if (job == null || !job.owner.equals(owner) || job.expired()) {
            throw new OpsException(OpsMediaService.Error.NOT_FOUND);
        }
        return job;
    }

    private void expire() {
        jobs.values().stream().filter(Job::expired).forEach(Job::dispose);
    }

    @Override
    public void close() {
        cleaner.shutdownNow();
        jobs.values().forEach(Job::dispose);
        worker.shutdownNow();
    }

    private final class Job implements Runnable {
        private final UUID id = UUID.randomUUID();
        private final UUID owner;
        private final Path dir;
        private final CountDownLatch done = new CountDownLatch(1);
        private volatile Instant expires;
        private Thread running;
        private boolean cancelled;
        private FfmpegVideoProcessor.Result result;
        private OpsError error;
        private OpsMediaView video;
        private OpsMediaView cover;

        Job(UUID owner, Path dir) {
            this.owner = owner;
            this.dir = dir;
        }

        @Override
        public void run() {
            synchronized (this) {
                if (cancelled) return;
                running = Thread.currentThread();
            }
            FfmpegVideoProcessor.Result output = null;
            OpsError failure = null;
            try {
                output = processor.convert(dir);
            } catch (OpsException rejected) {
                failure = rejected.error();
            } catch (RuntimeException unavailable) {
                failure = VIDEO_UNAVAILABLE;
            } finally {
                remove("input.mov");
                remove("probe.txt");
                synchronized (this) {
                    running = null;
                    result = output;
                    error = failure;
                    expires = Instant.now().plus(RETENTION);
                    if (cancelled || result == null) clearFiles();
                    if (!cancelled && error != null) LOG.warn("Video preparation {} failed: {}", id, error.code());
                    done.countDown();
                }
            }
        }

        synchronized View view() {
            if (cancelled) return new View(id, "CANCELLED", null, null, null, false, null, null);
            if (error != null) return new View(id, "FAILED", error.code(), null, null, false, null, null);
            if (result == null) return new View(id, "PROCESSING", null, null, null, false, null, null);
            return new View(id, "READY", null, result.durationSeconds(), result.orientation(), result.hasCover(),
                    video == null ? null : video.url(), cover == null ? null : cover.url());
        }

        synchronized View ready() {
            if (error != null) throw new OpsException(error);
            if (cancelled || result == null) throw new OpsException(VIDEO_NOT_READY);
            return view();
        }

        synchronized View save(boolean includeCover) {
            ready();
            OpsActor actor = new OpsActor(owner, null);
            try {
                if (video == null) video = media.savePrepared(dir.resolve("preview.mp4"), actor, true);
                if (includeCover && cover == null && result.hasCover()) cover = media.savePrepared(dir.resolve("cover.jpg"), actor, false);
            } catch (IOException failure) {
                throw new OpsException(VIDEO_UNAVAILABLE);
            }
            return view();
        }

        boolean expired() {
            return expires != null && Instant.now().isAfter(expires);
        }

        synchronized void dispose() {
            jobs.remove(id, this);
            cancelled = true;
            worker.remove(this);
            if (running != null) running.interrupt();
            else clearFiles();
            done.countDown();
        }

        private void clearFiles() {
            remove("input.mov");
            remove("probe.txt");
            remove("preview.mp4");
            remove("cover.jpg");
            remove("");
        }

        private void remove(String name) {
            try {
                Files.deleteIfExists(dir.resolve(name));
            } catch (IOException failure) {
                LOG.warn("Could not remove temporary video file {} for {}", name, id);
            }
        }
    }
}
