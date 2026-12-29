package com.lowaltitude.inspection.ops.media;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Random;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

class ImageUploadCompressorTest {

    @Test
    void keepsSmallImagesAndMissingFfmpegUntouched() {
        byte[] small = new byte[128];
        var compressor = new ImageUploadCompressor("nonexistent-ffmpeg-binary", 350 * 1024, 1600, 80);
        var smallResult = compressor.compressIfNeeded(small, "image/jpeg", "jpg");
        assertThat(smallResult.compressed()).isFalse();
        assertThat(smallResult.bytes()).isSameAs(small);
        assertThat(smallResult.contentType()).isEqualTo("image/jpeg");

        byte[] large = new byte[400 * 1024];
        var fallback = compressor.compressIfNeeded(large, "image/jpeg", "jpg");
        assertThat(fallback.compressed()).isFalse();
        assertThat(fallback.bytes()).isSameAs(large);
        assertThat(fallback.extension()).isEqualTo("jpg");
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "TEST_FFMPEG", matches = ".+")
    void compressesLargeJpegToSmallerWebpWhenSmaller() throws IOException {
        var photo = new BufferedImage(2000, 1400, BufferedImage.TYPE_INT_RGB);
        var random = new Random(42);
        for (int y = 0; y < photo.getHeight(); y++) {
            for (int x = 0; x < photo.getWidth(); x++) {
                photo.setRGB(x, y, random.nextInt());
            }
        }
        var out = new ByteArrayOutputStream();
        ImageIO.write(photo, "jpg", out);
        byte[] original = out.toByteArray();
        var compressor = new ImageUploadCompressor(System.getenv("TEST_FFMPEG"), 1024, 1600, 80);
        var result = compressor.compressIfNeeded(original, "image/jpeg", "jpg");
        assertThat(result.compressed()).isTrue();
        assertThat(result.contentType()).isEqualTo("image/webp");
        assertThat(result.extension()).isEqualTo("webp");
        assertThat(result.bytes().length).isLessThan(original.length);
    }
}
