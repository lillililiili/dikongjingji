package com.lowaltitude.inspection.ops.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;

import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;

class VideoPreparationTest {
    @TempDir Path dir;
    private final UUID owner = UUID.randomUUID();

    @Test
    void hevcWithBlackIntroProducesCompatibleMovieAndVisibleCoverWithoutPublishing() throws Exception {
        assumeTrue(installed("ffmpeg") && installed("ffprobe"));
        Path source = dir.resolve("test.mov");
        run("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=red:size=160x240:rate=12:duration=4",
                "-f", "lavfi", "-i", "sine=duration=4", "-vf", "drawbox=c=black:t=fill:enable='lt(t,1.8)'",
                "-c:v", "libx265", "-x265-params", "pools=1:frame-threads=1:log-level=error",
                "-tag:v", "hvc1", "-c:a", "aac", source.toString());
        Path store = dir.resolve("store");
        var media = new OpsMediaService(new LocalOpsMediaStore(store, "https://media.dev.localhost"));
        try (var jobs = new VideoPreparations(media, processor())) {
            UUID id = jobs.start(owner, new MockMultipartFile("file", Files.readAllBytes(source)));
            assertThatThrownBy(() -> jobs.status(UUID.randomUUID(), id)).hasMessage("COMMON_NOT_FOUND");
            var result = jobs.await(owner, id);
            assertThat(result.durationSeconds()).isEqualTo(4);
            assertThat(result.orientation()).isEqualTo("PORTRAIT");
            assertThat(result.videoUrl()).isNull();
            assertThat(result.hasCover()).isTrue();
            assertThatThrownBy(() -> jobs.asset(UUID.randomUUID(), id, "preview.mp4")).hasMessage("COMMON_NOT_FOUND");
            assertThatThrownBy(() -> jobs.asset(owner, id, "input.mov")).hasMessage("COMMON_NOT_FOUND");
            var jpg = jobs.asset(owner, id, "cover.jpg").content().getFile();
            assertThat(ImageIO.read(jpg).getRGB(10, 10) >> 16 & 255).isGreaterThan(200);
            var mp4 = jobs.asset(owner, id, "preview.mp4").content().getFile();
            assertThat(run("ffprobe", "-v", "error", "-show_entries", "stream=codec_name,pix_fmt",
                    "-of", "csv=p=0", mp4.toString())).contains("h264,yuv420p", "aac");
            var noCover = jobs.save(owner, id, false);
            assertThat(noCover.coverUrl()).isNull();
            var saved = jobs.save(owner, id, true);
            assertThat(saved.videoUrl()).isEqualTo(noCover.videoUrl());
            assertThat(saved.videoUrl()).endsWith(".mp4");
            assertThat(saved.coverUrl()).endsWith(".jpg");
            assertThat(jobs.save(owner, id, true)).isEqualTo(saved);
            jobs.cancel(owner, id);
            assertThat(mp4).doesNotExist();
            assertThat(jpg).doesNotExist();
            assertThatThrownBy(() -> jobs.status(owner, id)).isInstanceOf(OpsException.class);
        }
    }

    @Test
    void rejectsBrokenFilesAndClipsShorterThanThreeSeconds() throws Exception {
        assumeTrue(installed("ffmpeg") && installed("ffprobe"));
        Path input = dir.resolve("input.mov");
        Files.writeString(input, "0000ftypisom");
        assertThatThrownBy(() -> processor().convert(dir)).hasMessage("VIDEO_INVALID");
        run("ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=s=160x90:d=2",
                "-c:v", "libx264", input.toString());
        assertThatThrownBy(() -> processor().convert(dir)).hasMessage("VIDEO_DURATION");
    }

    @Test
    void missingEncoderIsRetryableAndNeverReturnsTheOriginal() throws Exception {
        Files.writeString(dir.resolve("input.mov"), "0000ftypisom");
        var missing = new FfmpegVideoProcessor("missing-encoder", "missing-probe", Duration.ofSeconds(1));
        assertThatThrownBy(() -> missing.convert(dir)).hasMessage("VIDEO_UNAVAILABLE");
        assertThat(dir.resolve("preview.mp4")).doesNotExist();
    }

    @Test
    void landscapeSilentClipWithoutVisibleFramesCanUseAManualCover() throws Exception {
        assumeTrue(installed("ffmpeg") && installed("ffprobe"));
        run("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=192x108:d=3", "-c:v", "libx264",
                dir.resolve("input.mov").toString());
        var result = processor().convert(dir);
        assertThat(result.durationSeconds()).isEqualTo(3);
        assertThat(result.orientation()).isEqualTo("LANDSCAPE");
        assertThat(result.hasCover()).isFalse();
        assertThat(dir.resolve("preview.mp4")).exists();
    }

    @Test
    void videoProcessingWillNotAcceptAnImageOrAClientSuppliedName() throws Exception {
        var media = new OpsMediaService(new LocalOpsMediaStore(dir, "https://media.dev.localhost"));
        var file = new MockMultipartFile("file", "clip.mov", "video/quicktime", new byte[]{ -1, -40, -1 });
        try (var jobs = new VideoPreparations(media, processor())) {
            assertThatThrownBy(() -> jobs.start(owner, file)).hasMessage("OPS_MEDIA_TYPE_UNSUPPORTED");
        }
    }

    private static FfmpegVideoProcessor processor() {
        return new FfmpegVideoProcessor("ffmpeg", "ffprobe", Duration.ofSeconds(40));
    }

    private static boolean installed(String tool) throws Exception {
        try {
            return run(tool, "-version").startsWith(tool);
        } catch (IOException absent) {
            return false;
        }
    }

    private static String run(String... args) throws Exception {
        var process = new ProcessBuilder(args).redirectError(ProcessBuilder.Redirect.INHERIT).start();
        try {
            assertThat(process.waitFor(30, TimeUnit.SECONDS)).isTrue();
            assertThat(process.exitValue()).isZero();
            return new String(process.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        } finally {
            process.destroyForcibly();
        }
    }
}
