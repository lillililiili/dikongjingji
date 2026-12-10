package com.lowaltitude.inspection.platform.map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.List;
import org.junit.jupiter.api.Test;

class PlatformMapSearchControllerTest {

    private final ActivityMeetingMap map = mock(ActivityMeetingMap.class);
    private final PlatformMapSearchController controller = new PlatformMapSearchController(map);

    @Test
    void searchesByCityAndKeywordAndProjectsSavedWgs84CenterToGcj02() {
        var place = new ActivityMeetingMap.Place(
                "龙湖星耀广场",
                "历下区工业北路71号",
                "高德地图",
                new Gcj02Transform.LngLat(117.1365, 36.6978),
                new Gcj02Transform.LngLat(117.1304, 36.6965));
        var upstream = new ActivityMeetingMap.Results(
                List.of(place),
                new Gcj02Transform.LngLat(117.1201, 36.6512),
                true);
        when(map.search("370100", "龙湖星耀")).thenReturn(upstream);

        var withoutSaved = controller.search("370100", " 龙湖星耀 ", null, null);
        assertThat(withoutSaved).isEqualTo(upstream);

        var withSaved = controller.search("370100", " 龙湖星耀 ", 117.1304, 36.6965);
        assertThat(withSaved.places()).containsExactly(place);
        assertThat(withSaved.center()).isEqualTo(Gcj02Transform.fromWgs84(117.1304, 36.6965));
        assertThat(withSaved.mapAvailable()).isTrue();
    }

    @Test
    void rejectsMalformedCityCodeOverlongKeywordAndUnpairedOrInvalidCoordinates() {
        assertThatThrownBy(() -> controller.search("3701", "", null, null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> controller.search("370100", "x".repeat(81), null, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> controller.search("370100", "", 117.0, null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> controller.search("370100", "", 181.0, 36.0)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> controller.search("370100", "", 117.0, 86.0)).isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(map);
    }
}
