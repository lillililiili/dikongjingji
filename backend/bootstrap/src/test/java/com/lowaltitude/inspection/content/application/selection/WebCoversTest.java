package com.lowaltitude.inspection.content.application.selection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.RETURNS_SELF;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import com.lowaltitude.inspection.ops.media.OpsMediaService.OpsMediaKind;
import com.lowaltitude.inspection.ops.media.OpsMediaService.OpsMediaView;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Optional;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

class WebCoversTest {
    private static final String URL = "https://files.example.org/public/ops/ops-media/" + UUID.randomUUID() + ".png";
    private final JdbcClient db = mock(JdbcClient.class, RETURNS_DEEP_STUBS);
    private final OpsMediaService media = mock(OpsMediaService.class);
    private final UUID operator = UUID.randomUUID();

    @Test
    void rendersThreeDistinctLandscapeImagesWithoutFonts() throws IOException {
        var fingerprints = new HashSet<Integer>();
        for (Topic topic : Topic.values()) {
            byte[] png = WebCovers.draw(topic);
            assertThat(png.length).isLessThan((int) OpsMediaService.MAX_IMAGE_BYTES);
            var image = ImageIO.read(new ByteArrayInputStream(png));
            assertThat(image.getWidth()).isEqualTo(1280);
            assertThat(image.getHeight()).isEqualTo(720);
            assertThat(image.getRGB(640, 360)).isNotEqualTo(image.getRGB(15, 15));
            fingerprints.add(Arrays.hashCode(png));
        }
        assertThat(fingerprints).hasSize(3);
    }

    @Test
    void usesOnlyTheConfiguredPlatformImageForItsTopicAndRespectsDisable() {
        when(media.isUploadedUrl(URL, false)).thenReturn(true);
        var disabled = new WebCovers(db, media, false, "", "", "https://outside.example/p.png");
        assertThat(disabled.ready()).isFalse();
        assertThat(disabled.select(Topic.ROBOT, operator)).isNull();
        assertThat(disabled.permits(Topic.DRONE, URL)).isFalse();
        var manual = new WebCovers(db, media, true, " " + URL + " ", "", "");
        assertThat(manual.ready()).isTrue();
        assertThat(manual.select(Topic.LOW_ALTITUDE, operator)).isEqualTo(URL);
        assertThat(manual.permits(Topic.LOW_ALTITUDE, URL)).isTrue();
        assertThat(manual.permits(Topic.ROBOT, "https://outside.example/p.png")).isFalse();
        assertThat(manual.select(Topic.ROBOT, null)).isNull();
        verifyNoInteractions(db);
        verify(media, never()).upload(any(), any());
    }

    @Test
    void generatesOnceThenReusesTheSavedUrlAndRechecksItAtPublication() {
        var covers = new WebCovers(db, media, true, "", "", "");
        var lookup = db.sql("SELECT url FROM content_news_web_cover WHERE topic = ?").param("DRONE").query(String.class);
        when(lookup.optional()).thenReturn(Optional.empty()).thenReturn(Optional.empty()).thenReturn(Optional.of(URL));
        var saving = mock(JdbcClient.StatementSpec.class, RETURNS_SELF);
        when(db.sql(startsWith("INSERT INTO content_news_web_cover"))).thenReturn(saving);
        when(media.isUploadedUrl(URL, false)).thenReturn(true);
        var actor = new OpsActor(operator, "资讯主题封面");
        when(media.upload(any(), eq(actor))).thenReturn(new OpsMediaView(URL, "cover.png", OpsMediaKind.IMAGE, "image/png", 100));
        assertThat(covers.ready()).isTrue();
        assertThat(covers.select(Topic.DRONE, operator)).isEqualTo(URL);
        assertThat(covers.select(Topic.DRONE, operator)).isEqualTo(URL);
        assertThat(covers.permits(Topic.DRONE, URL)).isTrue();
        when(media.isUploadedUrl(URL, false)).thenReturn(false);
        assertThat(covers.permits(Topic.DRONE, URL)).isFalse();
        verify(saving).params("DRONE", URL);
        verify(saving).update();
        verify(media).upload(any(byte[].class), eq(actor));
    }

    @Test
    void missingStorageNeverPersistsOrPublishesAnUnverifiedImage() {
        var covers = new WebCovers(db, media, true, "", "", "");
        when(media.upload(any(), any())).thenThrow(new OpsException(OpsMediaService.Error.STORE_UNAVAILABLE));
        assertThat(covers.select(Topic.ROBOT, operator)).isNull();
        verify(db, never()).sql(startsWith("INSERT"));
    }

    @Test
    void rechecksAfterLockWhenAnotherInstanceJustFilledTheCache() {
        var covers = new WebCovers(db, media, true, "", "", "");
        var lookup = db.sql("SELECT url FROM content_news_web_cover WHERE topic = ?").param("ROBOT").query(String.class);
        when(lookup.optional()).thenReturn(Optional.empty()).thenReturn(Optional.of(URL));
        when(media.isUploadedUrl(URL, false)).thenReturn(true);
        assertThat(covers.select(Topic.ROBOT, operator)).isEqualTo(URL);
        verify(db).sql(startsWith("SELECT pg_advisory_xact_lock"));
        verify(media, never()).upload(any(), any());
        verify(db, never()).sql(startsWith("INSERT"));
    }
}
