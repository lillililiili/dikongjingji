package com.lowaltitude.inspection.platform.map;

import java.net.http.HttpClient;
import java.util.Optional;
import java.util.regex.Pattern;

import com.lowaltitude.inspection.application.city.CityDirectoryReadService;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(PlatformMapProperties.class)
class PlatformMapConfiguration {

    private static final Pattern ADCODE = Pattern.compile("^[0-9]{6}$");

    /** 区县 adcode 的前四位加 00 就是地级市编码；只有平台城市目录里有的才返回。 */
    @Bean
    PlatformCityCodeResolver platformCityCodeResolver(CityDirectoryReadService cities) {
        return adcode -> {
            if (adcode == null || !ADCODE.matcher(adcode).matches()) {
                return Optional.empty();
            }
            String cityCode = adcode.substring(0, 4) + "00";
            boolean known = cities.directory().provinces().stream()
                    .flatMap(province -> province.cities().stream())
                    .anyMatch(city -> cityCode.equals(city.code()));
            return known ? Optional.of(cityCode) : Optional.empty();
        };
    }

    @Bean
    MapGeocoder mapGeocoder(PlatformMapProperties properties, PlatformCityCodeResolver cityCodes) {
        if (properties.provider() == PlatformMapProperties.Provider.NONE) {
            return MapGeocoder.unavailable();
        }
        PlatformMapProperties.Amap amap = properties.amap();
        if (amap.apiKey() == null || amap.apiKey().isBlank()) {
            throw new IllegalStateException(
                    "platform.map.amap.api-key must be configured when platform.map.provider is amap");
        }
        return new AmapMapGeocoder(client(amap), amap.apiKey().trim(), cityCodes);
    }

    static RestClient client(PlatformMapProperties.Amap amap) {
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(amap.connectTimeout())
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(amap.readTimeout());
        return RestClient.builder()
                .baseUrl(amap.baseUrl().toString())
                .requestFactory(requestFactory)
                .build();
    }
}
