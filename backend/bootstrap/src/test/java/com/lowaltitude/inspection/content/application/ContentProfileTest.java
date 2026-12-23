package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.UUID;

import javax.imageio.ImageIO;

import com.lowaltitude.inspection.content.infrastructure.ContentWordListFilter;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentProfileMapper;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

class ContentProfileTest {
    private final UUID user = UUID.randomUUID();
    private final ContentProfileMapper mapper = mock(ContentProfileMapper.class);
    private final ContentProfileService profiles = new ContentProfileService(mapper, user::equals, new ContentWordListFilter());

    @Test
    void onlyTheChosenTextIsPublicAndBothFieldsCanBeCleared() {
        assertThat(profiles.read(user)).isEqualTo(new ContentProfileService.Profile(null, null, null));
        var text = profiles.validate(" 星球 ", " 你好\r\n世界 ");
        profiles.save(user, text, null, false);
        verify(mapper).save(user, "星球", "你好\n世界", null, false);
        profiles.save(user, profiles.validate(" ", ""), null, true);
        verify(mapper).save(user, null, null, null, true);
        profiles.eraseForClosure(user);
        verify(mapper).erase(user);
    }

    @Test
    void aClosedAccountCannotWriteNewDataAfterErasure() {
        assertThatThrownBy(() -> profiles.save(UUID.randomUUID(), profiles.validate("用户", ""), null, false))
                .isInstanceOf(ContentException.class).hasMessage("UNAUTHORIZED");
        verifyNoInteractions(mapper);
    }

    @Test
    void limitsAndContactFiltersApplyBeforeSaving() {
        profiles.validate("星".repeat(20), "🍎".repeat(100));
        assertThatThrownBy(() -> profiles.validate("星".repeat(21), "")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> profiles.validate("星", "🍎".repeat(101))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> profiles.validate("星\n空", "")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> profiles.validate("加 微", "信")).hasMessage("PROFILE_BLOCKED");
        assertThatThrownBy(() -> profiles.validate("", "13800000000")).hasMessage("PROFILE_BLOCKED");
    }

    @Test
    void onlyTheCentreSquareIsRetainedAndEncodedAsAJpeg() throws Exception {
        var source = new BufferedImage(1800, 720, BufferedImage.TYPE_INT_RGB);
        var graphics = source.createGraphics();
        graphics.setColor(java.awt.Color.RED);
        graphics.fillRect(540, 0, 720, 720);
        graphics.dispose();
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(source, "png", bytes);
        byte[] image = ProfileAvatar.encode(new MockMultipartFile("file", "a.png", "image/png", bytes.toByteArray()));
        assertThat(image[0] & 255).isEqualTo(255);
        var actual = ImageIO.read(new ByteArrayInputStream(image));
        assertThat(actual.getWidth()).isEqualTo(512);
        assertThat(actual.getHeight()).isEqualTo(512);
        assertThat((actual.getRGB(3, 4) >> 16) & 255).isGreaterThan(230);
    }

    @Test
    void extensionAndClientContentTypeAreNotProofOfAnImage() {
        assertThatThrownBy(() -> ProfileAvatar.encode(new MockMultipartFile("file", "a.jpg", "image/jpeg",
                new byte[]{1, 2, 3, 4}))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ProfileAvatar.encode(new MockMultipartFile("file", new byte[5 * 1024 * 1024 + 1])))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
