package com.lowaltitude.inspection.ops.media;

import static com.lowaltitude.inspection.ops.media.VideoProcessingError.VIDEO_DURATION;
import static com.lowaltitude.inspection.ops.media.VideoProcessingError.VIDEO_INVALID;
import static com.lowaltitude.inspection.ops.media.VideoProcessingError.VIDEO_TIMEOUT;
import static com.lowaltitude.inspection.ops.media.VideoProcessingError.VIDEO_UNAVAILABLE;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Properties;
import java.util.concurrent.TimeUnit;

import com.lowaltitude.inspection.ops.common.OpsException;

/** 只处理工作目录中的普通文件。外部进程不接收用户文件名、网络地址或拼接的命令。 */
final class FfmpegVideoProcessor {
    private static final String SCALE = "scale='min(iw,if(gte(iw,ih),1920,1080))':"
            + "'min(ih,if(gte(iw,ih),1080,1920))':force_original_aspect_ratio=decrease:force_divisible_by=2";
    private final String ffmpeg;
    private final String ffprobe;
    private final Duration timeout;

    FfmpegVideoProcessor(String ffmpeg, String ffprobe, Duration timeout) {
        this.ffmpeg = ffmpeg;
        this.ffprobe = ffprobe;
        this.timeout = timeout;
    }

    record Result(int durationSeconds, String orientation, boolean hasCover) { }

    Result convert(Path dir) {
        long deadline = System.nanoTime() + timeout.toNanos();
        try {
            Movie original = probe(dir, deadline, "input.mov");
            if (original.seconds < 3 || original.seconds > 300) throw new OpsException(VIDEO_DURATION);

            run(dir, deadline, ffmpeg, "-nostdin", "-v", "error", "-xerror", "-threads", "2", "-filter_threads", "2",
                    "-protocol_whitelist", "file", "-f", "mov", "-enable_drefs", "0", "-max_pixels", "35651584",
                    "-i", "input.mov", "-map", "0:V:0", "-map", "0:a:0?", "-map_metadata", "-1", "-map_chapters", "-1",
                    "-t", "300", "-vf", SCALE, "-fpsmax", "30", "-c:v", "libx264", "-threads", "2",
                    "-preset", "veryfast", "-crf", "23", "-maxrate", "3000k", "-bufsize", "6000k",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", "-ac", "2", "-b:a", "128k",
                    "-movflags", "+faststart", "-fs", Long.toString(OpsMediaService.MAX_SUBMISSION_BYTES), "preview.mp4");

            // 根据自动旋转后的输出判断方向，不信任客户端宽高或未经旋转的编码尺寸。
            Movie output = probe(dir, deadline, "preview.mp4");
            if (Math.abs(output.seconds - original.seconds) > 0.5
                    || Files.size(dir.resolve("preview.mp4")) > OpsMediaService.MAX_SUBMISSION_BYTES) {
                throw new OpsException(VIDEO_INVALID);
            }

            // 每秒抽样，过滤掉超过 92% 像素接近黑色的画面。全黑视频仍可手选封面。
            run(dir, deadline, ffmpeg, "-nostdin", "-v", "error", "-threads", "2", "-filter_threads", "1",
                    "-protocol_whitelist", "file", "-i", "preview.mp4", "-an", "-vf",
                    "fps=1,scale='min(iw,1080)':'min(ih,1080)':force_original_aspect_ratio=decrease,"
                            + "blackframe=amount=0:threshold=40,metadata=mode=select:key=lavfi.blackframe.pblack:value=92:function=less",
                    "-frames:v", "1", "-threads", "1", "-pix_fmt", "yuvj420p", "-q:v", "3", "-update", "1", "cover.jpg");
            Path cover = dir.resolve("cover.jpg");
            boolean hasCover = Files.exists(cover) && Files.size(cover) > 0 && Files.size(cover) <= OpsMediaService.MAX_IMAGE_BYTES;
            return new Result((int) Math.round(output.seconds), output.width > output.height ? "LANDSCAPE" : "PORTRAIT", hasCover);
        } catch (IOException failure) {
            throw new OpsException(VIDEO_UNAVAILABLE);
        } catch (NumberFormatException invalid) {
            throw new OpsException(VIDEO_INVALID);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new OpsException(VIDEO_TIMEOUT);
        }
    }

    /** 仅扫描 MP4 顶级 ISO BMFF 盒头：完整 mdat 出现在完整 moov 之前时返回 true，需将 moov 前置以加速流式首帧起播。 */
    static boolean needsFaststart(byte[] mp4) {
        if (mp4 == null || mp4.length < 16) return false;
        boolean sawMdat = false;
        int offset = 0;
        while (offset + 8 <= mp4.length) {
            long size = Integer.toUnsignedLong(readBigEndianInt(mp4, offset));
            String type = new String(mp4, offset + 4, 4, java.nio.charset.StandardCharsets.US_ASCII);
            int header = 8;
            if (size == 1) {
                if (offset + 16 > mp4.length) return false;
                size = readBigEndianLong(mp4, offset + 8);
                header = 16;
            } else if (size == 0) {
                size = mp4.length - offset;
            }
            if (size < header || size > mp4.length - offset) return false;
            if ("moov".equals(type)) return sawMdat;
            if ("mdat".equals(type)) sawMdat = true;
            offset += (int) size;
        }
        return false;
    }

    /** 运营直传 MP4 的 moov 位于尾部时，无损重封装将 moov 移至文件头；编码器不可用或失败时安全回退原片。 */
    byte[] faststartMp4IfNeeded(byte[] mp4) {
        if (!needsFaststart(mp4)) return mp4;
        long deadline = System.nanoTime() + Math.min(timeout.toNanos(), Duration.ofSeconds(30).toNanos());
        Path workDir = null;
        try {
            workDir = Files.createTempDirectory("ops-faststart-");
            Files.write(workDir.resolve("input.mp4"), mp4);
            run(workDir, deadline, ffmpeg, "-nostdin", "-v", "error", "-xerror", "-threads", "1",
                    "-protocol_whitelist", "file", "-f", "mp4", "-enable_drefs", "0",
                    "-i", "input.mp4", "-map", "0:V:0", "-map", "0:a:0?", "-map_metadata", "-1", "-map_chapters", "-1",
                    "-c", "copy", "-movflags", "+faststart", "output.mp4");
            Path output = workDir.resolve("output.mp4");
            if (!Files.isRegularFile(output)) return mp4;
            long size = Files.size(output);
            if (size <= 0 || size > OpsMediaService.MAX_VIDEO_BYTES) return mp4;
            byte[] optimized = Files.readAllBytes(output);
            return needsFaststart(optimized) ? mp4 : optimized;
        } catch (IOException | OpsException failure) {
            return mp4;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return mp4;
        } finally {
            if (workDir != null) {
                try (var children = Files.list(workDir)) {
                    for (Path child : children.toList()) {
                        Files.deleteIfExists(child);
                    }
                    Files.deleteIfExists(workDir);
                } catch (IOException ignored) {
                    // Best-effort cleanup of temporary remux directory.
                }
            }
        }
    }

    private static int readBigEndianInt(byte[] data, int offset) {
        return ((data[offset] & 0xFF) << 24)
                | ((data[offset + 1] & 0xFF) << 16)
                | ((data[offset + 2] & 0xFF) << 8)
                | (data[offset + 3] & 0xFF);
    }

    private static long readBigEndianLong(byte[] data, int offset) {
        return ((long) readBigEndianInt(data, offset) << 32)
                | Integer.toUnsignedLong(readBigEndianInt(data, offset + 4));
    }

    private record Movie(int width, int height, double seconds) { }

    private Movie probe(Path dir, long deadline, String input) throws IOException, InterruptedException {
        run(dir, deadline, ffprobe, "-v", "error", "-protocol_whitelist", "file", "-f", "mov", "-enable_drefs", "0",
                "-threads", "1", "-max_pixels", "35651584", "-select_streams", "V:0",
                "-show_entries", "stream=width,height,duration:format=duration", "-of", "flat", input);
        Properties info = new Properties();
        try (var stream = Files.newInputStream(dir.resolve("probe.txt"))) {
            info.load(stream);
        }
        String prefix = "streams.stream.0.";
        int width = Integer.parseInt(info.getProperty(prefix + "width", "0"));
        int height = Integer.parseInt(info.getProperty(prefix + "height", "0"));
        String duration = info.getProperty(prefix + "duration", "").replace("\"", "");
        if (duration.isEmpty() || "N/A".equals(duration)) {
            duration = info.getProperty("format.duration", "").replace("\"", "");
        }
        double seconds = Double.parseDouble(duration);
        if (width < 2 || height < 2 || width > 8192 || height > 8192 || (long) width * height > 35651584
                || !Double.isFinite(seconds)) throw new OpsException(VIDEO_INVALID);
        return new Movie(width, height, seconds);
    }

    private void run(Path dir, long deadline, String... command) throws IOException, InterruptedException {
        long remaining = deadline - System.nanoTime();
        if (remaining <= 0 || Thread.interrupted()) throw new OpsException(VIDEO_TIMEOUT);
        ProcessBuilder builder = new ProcessBuilder(command).directory(dir.toFile())
                .redirectOutput(dir.resolve("probe.txt").toFile()).redirectError(ProcessBuilder.Redirect.DISCARD);
        // 避免把应用配置（数据库口令等）传给子进程。
        builder.environment().keySet().removeIf(k -> !k.equalsIgnoreCase("PATH") && !k.equalsIgnoreCase("SystemRoot"));
        Process child = builder.start();
        try {
            child.getOutputStream().close();
            if (!child.waitFor(remaining, TimeUnit.NANOSECONDS)) throw new OpsException(VIDEO_TIMEOUT);
            if (child.exitValue() != 0) throw new OpsException(VIDEO_INVALID);
        } finally {
            if (child.isAlive()) child.destroyForcibly().waitFor(5, TimeUnit.SECONDS);
        }
    }
}
