package com.lowaltitude.inspection.rental.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.lowaltitude.inspection.bootstrap.infrastructure.storage.PlatformStorage;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.file.Path;
import java.util.Base64;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class RentalProofStoreTest {
    @Test
    void onlyRealImagesOfTheDeclaredTypeAreAccepted(@TempDir Path path) throws Exception {
        var store = new RentalProofStore(PlatformStorage.local(), path.toString());
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(12, 12, BufferedImage.TYPE_INT_RGB), "png", out);
        String image = "data:image/png;base64," + Base64.getEncoder().encodeToString(out.toByteArray());
        UUID id = UUID.randomUUID();
        store.save(id, image);
        assertThat(store.read(id)).isEqualTo(image);
        assertThatThrownBy(() -> store.read(UUID.randomUUID())).isInstanceOf(RentalException.class);
        for (String invalid : new String[]{"https://example.com/picture.jpg", image.replace("png", "jpeg"),
                "data:image/png;base64,AAAAAAAAAAAAAAAAAAAA", "data:image/png;base64," + "A".repeat(2900000)}) {
            assertThatThrownBy(() -> store.save(UUID.randomUUID(), invalid)).isInstanceOf(IllegalArgumentException.class);
        }
    }
}
