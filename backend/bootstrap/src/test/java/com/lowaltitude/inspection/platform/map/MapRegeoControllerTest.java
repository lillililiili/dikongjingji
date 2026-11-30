package com.lowaltitude.inspection.platform.map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class MapRegeoControllerTest {

    private final List<double[]> calls = new CopyOnWriteArrayList<>();

    @Test
    void returnsTheAddressForWgs84Coordinates() throws Exception {
        MockMvc mvc = controller((longitude, latitude) -> {
            calls.add(new double[] {longitude, latitude});
            return Optional.of(new MapGeocoder.Address(
                    "山东省东营市东营区府前大街55号", "370500", "山东省", "东营市", "东营区", null));
        });

        mvc.perform(get("/api/v1/platform/map/regeo")
                        .queryParam("longitude", "118.6749")
                        .queryParam("latitude", "37.4347"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.formattedAddress").value("山东省东营市东营区府前大街55号"))
                .andExpect(jsonPath("$.cityCode").value("370500"))
                .andExpect(jsonPath("$.province").value("山东省"))
                .andExpect(jsonPath("$.city").value("东营市"))
                .andExpect(jsonPath("$.district").value("东营区"))
                .andExpect(jsonPath("$.street").isEmpty());
        // 控制器把 WGS84 原样交给适配器，换算只在适配器里做。
        assertThat(calls).singleElement().satisfies(call -> {
            assertThat(call[0]).isEqualTo(118.6749);
            assertThat(call[1]).isEqualTo(37.4347);
        });
    }

    @Test
    void answersNoContentWhenTheProviderHasNothing() throws Exception {
        controller(MapGeocoder.unavailable())
                .perform(get("/api/v1/platform/map/regeo")
                        .queryParam("longitude", "118.6749")
                        .queryParam("latitude", "37.4347"))
                .andExpect(status().isNoContent())
                .andExpect(content().string(""));
    }

    @Test
    void rejectsMissingOrOutOfRangeCoordinatesWithoutCallingTheProvider() throws Exception {
        MockMvc mvc = controller((longitude, latitude) -> {
            calls.add(new double[] {longitude, latitude});
            return Optional.empty();
        });
        String[][] invalid = {
                {"181", "37"}, {"118", "-90.5"}, {"NaN", "37"}, {"118", "Infinity"}, {"east", "37"},
        };
        for (String[] pair : invalid) {
            mvc.perform(get("/api/v1/platform/map/regeo")
                            .header("X-Request-Id", "regeo-test")
                            .queryParam("longitude", pair[0])
                            .queryParam("latitude", pair[1]))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("COMMON_INVALID_ARGUMENT"))
                    .andExpect(jsonPath("$.traceId").value("regeo-test"));
        }
        mvc.perform(get("/api/v1/platform/map/regeo").queryParam("longitude", "118"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMON_INVALID_ARGUMENT"));
        assertThat(calls).isEmpty();
    }

    private MockMvc controller(MapGeocoder geocoder) {
        return MockMvcBuilders.standaloneSetup(new PlatformMapRegeoController(geocoder)).build();
    }
}
