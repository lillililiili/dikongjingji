package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import javax.imageio.ImageIO;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

class KnowledgeProofImageTest {
    @Test
    void reencodesPixelsAndDiscardsOriginalFilePayload() throws Exception {
        var png = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(40, 20, BufferedImage.TYPE_INT_RGB), "png", png);
        png.write("PRIVATE_METADATA".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        byte[] image = KnowledgeProofImage.encode(new MockMultipartFile("file", png.toByteArray()));
        assertThat(ImageIO.read(new ByteArrayInputStream(image)).getWidth()).isEqualTo(40);
        assertThat(new String(image, java.nio.charset.StandardCharsets.ISO_8859_1)).doesNotContain("PRIVATE_METADATA");
        assertThat(image[0] & 0xff).isEqualTo(0xff);
        assertThat(image[1] & 0xff).isEqualTo(0xd8);
    }

    @Test
    void refusesPretendImagesAndOversizedUploads() {
        assertThatThrownBy(() -> KnowledgeProofImage.encode(new MockMultipartFile("file", "image.png",
                "image/png", new byte[]{1, 2}))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> KnowledgeProofImage.encode(new MockMultipartFile("file", new byte[5 * 1024 * 1024 + 1])))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
