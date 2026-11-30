package com.lowaltitude.inspection.platform.map;

import java.util.Locale;
import java.util.Optional;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * 高德 Web 服务逆地理编码 {@code GET /v3/geocode/regeo}。入参是平台的 WGS84 坐标，这里换算成高德的 GCJ-02 再发；
 * 请求失败、超时、status 不为 1、没有 formatted_address 都返回空并记一条 WARN（不记 key，也不记服务商异常原文，
 * 因为原文会带上整个请求地址）。
 */
final class AmapMapGeocoder implements MapGeocoder {

    private static final Logger log = LoggerFactory.getLogger(AmapMapGeocoder.class);

    private final RestClient restClient;
    private final String apiKey;
    private final PlatformCityCodeResolver cityCodes;

    AmapMapGeocoder(RestClient restClient, String apiKey, PlatformCityCodeResolver cityCodes) {
        this.restClient = restClient;
        this.apiKey = apiKey;
        this.cityCodes = cityCodes;
    }

    @Override
    public Optional<Address> reverse(double longitude, double latitude) {
        Gcj02Transform.LngLat gcj = Gcj02Transform.fromWgs84(longitude, latitude);
        String location = String.format(Locale.ROOT, "%.6f,%.6f", gcj.longitude(), gcj.latitude());
        JsonNode response;
        try {
            response = restClient.get()
                    .uri(uriBuilder -> uriBuilder
                            .path("/v3/geocode/regeo")
                            .queryParam("location", location)
                            .queryParam("extensions", "base")
                            .queryParam("output", "JSON")
                            .queryParam("key", apiKey)
                            .build())
                    .retrieve()
                    .body(JsonNode.class);
        } catch (RestClientException exception) {
            log.warn("map provider request failed: {}", exception.getClass().getSimpleName());
            return Optional.empty();
        }
        if (response == null || !"1".equals(text(response, "status"))) {
            log.warn("map provider returned no result: infocode={}",
                    response == null ? "none" : text(response, "infocode"));
            return Optional.empty();
        }
        JsonNode regeocode = response.path("regeocode");
        String formatted = text(regeocode, "formatted_address");
        if (formatted == null) {
            return Optional.empty();
        }
        JsonNode component = regeocode.path("addressComponent");
        String province = text(component, "province");
        // 直辖市的 city 是空数组，用省名。
        String city = text(component, "city");
        if (city == null) {
            city = province;
        }
        JsonNode streetNumber = component.path("streetNumber");
        String street = text(streetNumber, "street");
        String number = text(streetNumber, "number");
        if (street != null && number != null) {
            street = street + number;
        }
        String adcode = text(component, "adcode");
        String cityCode = adcode == null ? null : cityCodes.resolve(adcode).orElse(null);
        return Optional.of(new Address(
                formatted,
                cityCode,
                province,
                city,
                text(component, "district"),
                street));
    }

    /** 高德把“没有”写成空字符串或空数组，这里统一成 null。 */
    private static String text(JsonNode node, String field) {
        JsonNode value = node.path(field);
        if (!value.isTextual() || value.asText().isBlank()) {
            return null;
        }
        return value.asText();
    }
}
