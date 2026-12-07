package com.lowaltitude.inspection.platform.map;

import java.util.Optional;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class PlatformMapPreviewControllerTest {
    private final ActivityMeetingMap map = mock(ActivityMeetingMap.class);
    private final PlatformMapPreviewController controller = new PlatformMapPreviewController(map);

    @Test
    void forwardsMapCoordinatesAndViewportAndOnlyCachesAValidImageOnTheDevice() {
        byte[] png = {1, 2, 3};
        when(map.image(117.087, 36.655, 16, 390, 670)).thenReturn(Optional.of(png), Optional.empty());
        var ready = controller.preview(117.087, 36.655, 16, 390, 670);
        assertThat(ready.getBody()).isEqualTo(png);
        assertThat(ready.getHeaders().getContentType().toString()).isEqualTo("image/png");
        assertThat(ready.getHeaders().getCacheControl()).contains("private");
        var failed = controller.preview(117.087, 36.655, 16, 390, 670);
        assertThat(failed.getStatusCode().value()).isEqualTo(503);
        assertThat(failed.getHeaders().getCacheControl()).contains("no-store");
    }

    @Test
    void rejectsInvalidViewportsAndCoordinatesBeforeContactingTheProvider() {
        assertThat(controller.preview(181, 36, 16, 390, 670).getStatusCode().value()).isEqualTo(400);
        assertThat(controller.preview(117, Double.NaN, 16, 390, 670).getStatusCode().value()).isEqualTo(400);
        assertThat(controller.preview(117, 36, 18, 390, 670).getStatusCode().value()).isEqualTo(400);
        assertThat(controller.preview(117, 36, 16, 0, 670).getStatusCode().value()).isEqualTo(400);
        assertThat(controller.preview(117, 36, 16, 390, 2000).getStatusCode().value()).isEqualTo(400);
        verifyNoInteractions(map);
    }
}
