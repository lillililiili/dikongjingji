package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import static com.lowaltitude.inspection.bootstrap.infrastructure.moderation.NewsIntelligenceConfiguration.readImage;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.lowaltitude.inspection.ops.media.OpsMediaService;
import com.lowaltitude.inspection.ops.media.OpsMediaService.OpsMediaContent;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;

class NewsReviewImageTest {
    private final OpsMediaService media = mock(OpsMediaService.class);
    private static final String FILE = "81673d13-f53d-4bda-90a5-c4f13a4af7da.png";
    private static final String PUBLIC = "https://media.example.org/ops-media/" + FILE;

    @Test void refusesUnknownAndPrivatePathsBeforeReading() {
        assertThat(readImage(null, PUBLIC)).isNull();
        assertThat(readImage(media, null)).isNull();
        assertThat(readImage(media, "https://unrelated.example/" + FILE)).isNull();
        assertThat(readImage(media, "/private/" + FILE)).isNull();
        verify(media, never()).open(anyString());
    }

    @Test void acceptsOnlyControlledNonEmptyObjectsWithinUploadLimit() {
        when(media.isUploadedUrl(PUBLIC, false)).thenReturn(true);
        when(media.open(FILE)).thenReturn(image(12), image(0), image((int) OpsMediaService.MAX_IMAGE_BYTES + 1))
                .thenThrow(new IllegalStateException());
        assertThat(readImage(media, PUBLIC)).hasSize(12);
        for (int i = 0; i < 3; i++) assertThat(readImage(media, PUBLIC)).isNull();
    }

    private OpsMediaContent image(int size) {
        return new OpsMediaContent("image/png", new ByteArrayResource(new byte[size]));
    }
}
