package com.lowaltitude.inspection.ops.media;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.TimeUnit;

/** One static frame only. The input filename, decoder and size never come from a shell command. */
final class ThumbnailEncoder {
    private final String ffmpeg;

    ThumbnailEncoder(String ffmpeg) {
        this.ffmpeg = ffmpeg;
    }

    byte[] encode(byte[] input, String extension, int edge) throws IOException, InterruptedException {
        String decoder = switch (extension) {
            case "jpg" -> "mjpeg";
            case "png" -> "png";
            case "webp" -> "webp";
            default -> throw new IllegalArgumentException("Unsupported image format");
        };
        Path dir = Files.createTempDirectory("public-thumb-");
        Path source = dir.resolve("source." + extension);
        Path result = dir.resolve("thumb.webp");
        try {
            Files.write(source, input);
            String scale = "scale='min(iw," + edge + ")':'min(ih," + edge + ")':force_original_aspect_ratio=decrease";
            ProcessBuilder builder = new ProcessBuilder(ffmpeg, "-nostdin", "-v", "error", "-xerror",
                    "-threads", "1", "-filter_threads", "1", "-protocol_whitelist", "file",
                    "-f", "image2", "-pattern_type", "none", "-c:v", decoder, "-max_pixels", "35651584",
                    "-i", source.getFileName().toString(), "-map_metadata", "-1", "-frames:v", "1",
                    "-vf", scale, "-c:v", "libwebp", "-threads", "1", "-quality", edge == 960 ? "80" : "74",
                    "-f", "webp", "thumb.webp")
                    .directory(dir.toFile()).redirectOutput(ProcessBuilder.Redirect.DISCARD)
                    .redirectError(ProcessBuilder.Redirect.DISCARD);
            builder.environment().keySet().removeIf(k -> !k.equalsIgnoreCase("PATH") && !k.equalsIgnoreCase("SystemRoot"));
            Process process = builder.start();
            try {
                process.getOutputStream().close();
                if (!process.waitFor(6, TimeUnit.SECONDS) || process.exitValue() != 0
                        || !Files.exists(result) || Files.size(result) < 16) {
                    throw new IOException("Thumbnail conversion failed");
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
