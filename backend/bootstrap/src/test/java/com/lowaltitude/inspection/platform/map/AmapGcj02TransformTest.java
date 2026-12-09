package com.lowaltitude.inspection.platform.map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class AmapGcj02TransformTest {

    @Test
    void keepsTheSelectedBuildingOnRoundTrip() {
        var saved = Gcj02Transform.toWgs84(117.086995, 36.655167);
        var map = Gcj02Transform.fromWgs84(saved.longitude(), saved.latitude());
        org.junit.jupiter.api.Assertions.assertEquals(117.086995, map.longitude(), 0.000001);
        org.junit.jupiter.api.Assertions.assertEquals(36.655167, map.latitude(), 0.000001);
    }

    /** 公开的 WGS84 → GCJ-02 对照点（eviltransform 项目的测试数据：北京、上海、深圳）。 */
    @ParameterizedTest
    @CsvSource({
            "116.377817, 39.911954, 116.38404722455657, 39.91334545536069",
            "121.5272106, 31.1774276, 121.531541859215, 31.17530398364597",
            "113.912316, 22.543847, 113.9171764808363, 22.540796131694766",
    })
    void matchesPublishedReferencePoints(double wgsLng, double wgsLat, double gcjLng, double gcjLat) {
        Gcj02Transform.LngLat gcj = Gcj02Transform.fromWgs84(wgsLng, wgsLat);

        assertThat(gcj.longitude()).isCloseTo(gcjLng, within(1e-6));
        assertThat(gcj.latitude()).isCloseTo(gcjLat, within(1e-6));
    }

    @Test
    void shiftsTiananmenByTheUsualBeijingOffset() {
        Gcj02Transform.LngLat gcj = Gcj02Transform.fromWgs84(116.3912757, 39.906217);

        // 北京一带的偏移：经度约 +0.0062°，纬度约 +0.0014°。
        assertThat(gcj.longitude() - 116.3912757).isCloseTo(0.0062, within(1e-4));
        assertThat(gcj.latitude() - 39.906217).isCloseTo(0.0014, within(1e-4));
    }

    @Test
    void leavesPointsOutsideChinaUnchanged() {
        assertThat(Gcj02Transform.fromWgs84(-0.1276, 51.5072))
                .isEqualTo(new Gcj02Transform.LngLat(-0.1276, 51.5072));
        assertThat(Gcj02Transform.outOfChina(116.39, 39.9)).isFalse();
    }
}
