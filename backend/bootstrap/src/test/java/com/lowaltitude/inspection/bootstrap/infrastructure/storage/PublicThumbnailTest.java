package com.lowaltitude.inspection.bootstrap.infrastructure.storage;

import static org.assertj.core.api.Assertions.assertThat;

import com.lowaltitude.inspection.ops.media.PublicThumbnailController;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.util.Random;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

class PublicThumbnailTest {
    private static final String NAME = "01234567-89ab-4def-8123-456789abcdef.jpg";
    private static final S3SigV4Signer.Credentials AUTH = new S3SigV4Signer.Credentials("unit", "unit-test-only");
    private static final Clock CLOCK = Clock.systemUTC();

    private static PublicThumbnailController controller(FakeS3Server server, String binary) {
        var client = new S3ObjectClient(new S3ObjectClient.Settings(server.endpoint(), "us-east-1", AUTH,
                true, Duration.ofSeconds(4)), S3ObjectClient.httpClient(Duration.ofSeconds(2)), CLOCK);
        return new PublicThumbnailController(PlatformStorage.s3(client, "unit-private", "unit-public",
                "https://files.example.test/unit-public"), binary);
    }

    @Test
    void onlyAllowsPublicImagesAndKnownSizes() throws IOException {
        try (var server = new FakeS3Server(AUTH, "us-east-1", CLOCK)) {
            var api = controller(server, "unused");
            assertThat(api.get("481", "ops", NAME).getStatusCode().value()).isEqualTo(404);
            assertThat(api.get("480", "private", NAME).getStatusCode().value()).isEqualTo(404);
            assertThat(api.get("480", "ops", "../" + NAME).getStatusCode().value()).isEqualTo(404);
            assertThat(api.get("480", "ops", NAME.replace("jpg", "mp4")).getStatusCode().value()).isEqualTo(404);
            assertThat(server.requests()).isEmpty();
            assertThat(api.get("160", "ops", NAME).getStatusCode().value()).isEqualTo(404);
            server.failWith(503);
            assertThat(api.get("960", "mall", NAME).getStatusCode().value()).isEqualTo(503);
        }
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "TEST_FFMPEG", matches = ".+")
    void createsCacheOnceAndKeepsOriginal() throws IOException {
        var photo = new BufferedImage(1200, 800, BufferedImage.TYPE_INT_RGB);
        var random = new Random(123);
        for (int y = 0; y < photo.getHeight(); y++) {
            for (int x = 0; x < photo.getWidth(); x++) photo.setRGB(x, y, random.nextInt());
        }
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(photo, "jpg", bytes);
        try (var server = new FakeS3Server(AUTH, "us-east-1", CLOCK)) {
            var api = controller(server, System.getenv("TEST_FFMPEG"));
            server.putDirectly("unit-public", "ops/ops-media/" + NAME, bytes.toByteArray());
            var result = api.get("480", "ops", NAME);
            assertThat(result.getStatusCode().value()).isEqualTo(200);
            assertThat(result.getHeaders().getContentType().toString()).isEqualTo("image/webp");
            assertThat(result.getHeaders().getCacheControl()).contains("public", "immutable");
            assertThat(result.getBody().length).isLessThan(bytes.size());
            assertThat(server.object("unit-public", "ops/ops-media/" + NAME)).isEqualTo(bytes.toByteArray());
            int requests = server.requests().size();
            assertThat(api.get("480", "ops", NAME).getBody()).isEqualTo(result.getBody());
            assertThat(server.requests()).hasSize(requests + 1);
            assertThat(api.get("480", "mall", NAME).getStatusCode().value()).isEqualTo(404);
        }
    }
}
