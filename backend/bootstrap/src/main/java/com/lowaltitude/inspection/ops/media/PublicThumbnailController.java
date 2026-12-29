package com.lowaltitude.inspection.ops.media;

import com.lowaltitude.inspection.bootstrap.infrastructure.storage.PlatformStorage;
import com.lowaltitude.inspection.bootstrap.infrastructure.storage.S3ObjectClient.ObjectStorageUnavailableException;
import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** Only public UUID images. Never accept arbitrary URLs, object keys or private buckets. */
@RestController
public final class PublicThumbnailController {
    private static final Logger LOG = LoggerFactory.getLogger(PublicThumbnailController.class);
    private static final Pattern IMAGE = Pattern.compile(
            "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\\.(jpg|png|webp)");
    private static final Set<String> SIZES = Set.of("160", "480", "960");
    private static final MediaType WEBP = MediaType.parseMediaType("image/webp");
    private static final CacheControl CACHE = CacheControl.maxAge(Duration.ofDays(30)).cachePublic().immutable();
    private final PlatformStorage storage;
    private final ThumbnailEncoder encoder;
    private final Semaphore conversions = new Semaphore(2, true);

    public PublicThumbnailController(PlatformStorage storage, @Value("${content.video.ffmpeg:ffmpeg}") String ffmpeg) {
        this.storage = storage;
        this.encoder = new ThumbnailEncoder(ffmpeg);
    }

    @GetMapping("/api/v1/media/thumb/{size}/{area}/{file}")
    public ResponseEntity<byte[]> get(@PathVariable("size") String size, @PathVariable("area") String area,
                                      @PathVariable("file") String file) {
        String prefix = switch (area) {
            case "ops" -> "ops-media/";
            case "mall" -> "products/";
            default -> null;
        };
        if (!storage.isS3() || prefix == null || !SIZES.contains(size) || !IMAGE.matcher(file).matches()) {
            return ResponseEntity.notFound().build();
        }

        PlatformStorage.Area source = storage.publicArea(area);
        PlatformStorage.Area cache = storage.publicArea("thumbnails");
        String key = "v1/" + size + "/" + area + "/" + file + ".webp";
        try {
            byte[] hit = cache.get(key).orElse(null);
            if (hit != null) return image(hit);
            if (!conversions.tryAcquire(2, TimeUnit.SECONDS)) return unavailable();
            try {
                return generate(source, prefix + file, cache, key, Integer.parseInt(size));
            } finally {
                conversions.release();
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return unavailable();
        } catch (IOException | ObjectStorageUnavailableException failure) {
            LOG.warn("Public thumbnail unavailable: {}", failure.getClass().getSimpleName());
            return unavailable();
        }
    }

    private ResponseEntity<byte[]> generate(PlatformStorage.Area source, String file, PlatformStorage.Area cache,
                                             String key, int size) throws IOException, InterruptedException {
        byte[] original;
        try (InputStream stream = source.open(file).orElse(null)) {
            if (stream == null) return ResponseEntity.notFound().build();
            original = stream.readNBytes(5 * 1024 * 1024 + 1);
        }
        if (original.length > 5 * 1024 * 1024 || original.length == 0) return unavailable();
        String suffix = file.substring(file.lastIndexOf('.') + 1);
        byte[] thumb = encoder.encode(original, suffix, size);
        if (thumb.length >= original.length) {
            // Never serve unchecked original bytes under the API origin.
            return ResponseEntity.status(302).cacheControl(CACHE)
                    .location(java.net.URI.create(source.publicUrl(file))).build();
        }
        try {
            cache.put(key, thumb, "image/webp");
        } catch (ObjectStorageUnavailableException failure) {
            LOG.warn("Thumbnail cache write failed, serving generated image");
        }
        return image(thumb);
    }

    private static ResponseEntity<byte[]> image(byte[] bytes) {
        return ResponseEntity.ok().contentType(WEBP).cacheControl(CACHE).body(bytes);
    }

    private static ResponseEntity<byte[]> unavailable() {
        return ResponseEntity.status(503).cacheControl(CacheControl.noStore()).build();
    }
}
