package com.lowaltitude.inspection.ops.media;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Safe automatic compression for uploaded images larger than {@value #DEFAULT_THRESHOLD_BYTES} bytes.
 * Keeps smaller images untouched to avoid repeated lossy recompression, preserves aspect ratio within
 * {@value #DEFAULT_MAX_EDGE} px, strips metadata, and uses WebP only when strictly smaller than input.
 */
public final class ImageUploadCompressor {

    public static final int DEFAULT_THRESHOLD_BYTES = 350 * 1024;
    public static final int DEFAULT_MAX_EDGE = 1600;
    public static final int DEFAULT_QUALITY = 80;

    private static final Logger LOG = LoggerFactory.getLogger(ImageUploadCompressor.class);

    private final String ffmpeg;
    private final int thresholdBytes;
    private final int maxEdge;
    private final int quality;

    public ImageUploadCompressor(String ffmpeg) {
        this(ffmpeg, DEFAULT_THRESHOLD_BYTES, DEFAULT_MAX_EDGE, DEFAULT_QUALITY);
    }

    public ImageUploadCompressor(String ffmpeg, int thresholdBytes, int maxEdge, int quality) {
        this.ffmpeg = ffmpeg;
        this.thresholdBytes = thresholdBytes;
        this.maxEdge = maxEdge;
        this.quality = quality;
    }

    public record Result(byte[] bytes, String contentType, String extension, boolean compressed) {}

    /**
     * Compress an image to WebP when it exceeds the size threshold and ffmpeg produces a strictly smaller result.
     * On any conversion failure or if ffmpeg is unavailable, returns the original image untouched.
     */
    public Result compressIfNeeded(byte[] input, String contentType, String extension) {
        if (input == null || input.length <= thresholdBytes || ffmpeg == null || ffmpeg.isBlank()) {
            return new Result(input, contentType, extension, false);
        }
        String decoder = switch (extension) {
            case "jpg" -> "mjpeg";
            case "png" -> "png";
            case "webp" -> "webp";
            default -> null;
        };
        if (decoder == null) {
            return new Result(input, contentType, extension, false);
        }
        try {
            byte[] webp = encodeWebp(input, extension, decoder);
            if (webp != null && webp.length > 16 && webp.length < input.length) {
                LOG.info("auto-compressed uploaded image {} -> webp ({} -> {} bytes)",
                        extension, input.length, webp.length);
                return new Result(webp, "image/webp", "webp", true);
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            LOG.warn("image auto-compression interrupted, keeping original");
        } catch (IOException | RuntimeException failure) {
            LOG.warn("image auto-compression skipped ({}), keeping original", failure.getClass().getSimpleName());
        }
        return new Result(input, contentType, extension, false);
    }

    private byte[] encodeWebp(byte[] input, String extension, String decoder)
            throws IOException, InterruptedException {
        Path dir = Files.createTempDirectory("img-compress-");
        Path source = dir.resolve("source." + extension);
        Path result = dir.resolve("compressed.webp");
        try {
            Files.write(source, input);
            String scale = "scale='min(iw," + maxEdge + ")':'min(ih," + maxEdge + ")':force_original_aspect_ratio=decrease";
            ProcessBuilder builder = new ProcessBuilder(ffmpeg, "-nostdin", "-v", "error", "-xerror",
                    "-threads", "1", "-filter_threads", "1", "-protocol_whitelist", "file",
                    "-f", "image2", "-pattern_type", "none", "-c:v", decoder, "-max_pixels", "35651584",
                    "-i", source.getFileName().toString(), "-map_metadata", "-1", "-frames:v", "1",
                    "-vf", scale, "-c:v", "libwebp", "-threads", "1", "-quality", String.valueOf(quality),
                    "-f", "webp", "compressed.webp")
                    .directory(dir.toFile()).redirectOutput(ProcessBuilder.Redirect.DISCARD)
                    .redirectError(ProcessBuilder.Redirect.DISCARD);
            builder.environment().keySet().removeIf(k -> !k.equalsIgnoreCase("PATH") && !k.equalsIgnoreCase("SystemRoot"));
            Process process = builder.start();
            try {
                process.getOutputStream().close();
                if (!process.waitFor(10, TimeUnit.SECONDS) || process.exitValue() != 0
                        || !Files.exists(result) || Files.size(result) < 16) {
                    return null;
                }
                return Files.readAllBytes(result);
            } finally {
                if (process.isAlive()) process.destroyForcibly().waitFor();
            }
        } finally {
            Files.deleteIfExists(result);
            Files.deleteIfExists(source);
            Files.deleteIfExists(dir);
        }
    }
}
