package com.lowaltitude.inspection.platform.map;

import java.net.URI;
import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** platform.map：地图服务商（2026-11-30 上线决定：高德），逆地理编码用。 */
@ConfigurationProperties("platform.map")
record PlatformMapProperties(
        @DefaultValue("none") Provider provider,
        @DefaultValue Amap amap
) {

    enum Provider {
        NONE,
        AMAP
    }

    record Amap(
            @DefaultValue("https://restapi.amap.com") URI baseUrl,
            @DefaultValue("") String apiKey,
            @DefaultValue("3s") Duration connectTimeout,
            @DefaultValue("3s") Duration readTimeout
    ) {
    }
}
