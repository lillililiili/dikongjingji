package com.lowaltitude.inspection.platform.map;

import com.fasterxml.jackson.databind.JsonNode;
import com.lowaltitude.inspection.infrastructure.persistence.PlatformMapPlaceMapper;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/** Workbench place search and shared map preview. The provider key stays on the server. */
@Service
public class ActivityMeetingMap {
    record Place(String name, String address, String source, Gcj02Transform.LngLat mapPoint,
                 Gcj02Transform.LngLat point) {}
    record Results(List<Place> places, Gcj02Transform.LngLat center, boolean mapAvailable) {}
    private final PlatformMapPlaceMapper places;
    private final PlatformMapProperties properties;
    private final RestClient client;

    public ActivityMeetingMap(PlatformMapPlaceMapper places, PlatformMapProperties properties) {
        this.places = places;
        this.properties = properties;
        this.client = PlatformMapConfiguration.client(properties.amap());
    }

    Results search(String city, String keyword) {
        List<Place> result = new ArrayList<>();
        for (var p : places.find(city, keyword.replaceAll("(?U)\\s+", ""), null, null)) {
            result.add(new Place(p.name(), p.address(), "常用地点",
                    Gcj02Transform.fromWgs84(p.longitude(), p.latitude()),
                    new Gcj02Transform.LngLat(p.longitude(), p.latitude())));
        }
        boolean available = properties.provider() == PlatformMapProperties.Provider.AMAP;
        Gcj02Transform.LngLat center = null;
        if (available) {
            try {
                if (!keyword.isBlank()) {
                    JsonNode data = client.get().uri(b -> b.path("/v5/place/text")
                            .queryParam("keywords", "{q}").queryParam("region", city).queryParam("city_limit", true)
                            .queryParam("page_size", 12).queryParam("key", properties.amap().apiKey()).build(keyword))
                            .retrieve().body(JsonNode.class);
                    check(data);
                    for (JsonNode p : data.path("pois")) {
                        var pin = coordinates(p.path("location").asText(""));
                        String name = p.path("name").asText("");
                        if (pin == null || name.isBlank()) continue;
                        result.add(new Place(name, p.path("address").asText(""), "高德地图", pin,
                                Gcj02Transform.toWgs84(pin.longitude(), pin.latitude())));
                    }
                }
                if (result.isEmpty() && keyword.isEmpty()) {
                    JsonNode data = client.get().uri(b -> b.path("/v3/config/district").queryParam("keywords", city)
                            .queryParam("subdistrict", 0).queryParam("key", properties.amap().apiKey()).build())
                            .retrieve().body(JsonNode.class);
                    check(data);
                    var district = data.path("districts").path(0);
                    if (city.equals(district.path("adcode").asText())) center = coordinates(district.path("center").asText(""));
                }
            } catch (RestClientException | IllegalStateException failure) {
                available = false;
            }
        }
        return new Results(List.copyOf(result), result.isEmpty() ? center : result.get(0).mapPoint(), available);
    }

    Optional<byte[]> image(double longitude, double latitude, int zoom, int width, int height) {
        if (properties.provider() != PlatformMapProperties.Provider.AMAP) return Optional.empty();
        try {
            ResponseEntity<byte[]> response = client.get().uri(b -> b.path("/v3/staticmap")
                    .queryParam("location", longitude + "," + latitude).queryParam("zoom", zoom)
                    .queryParam("size", width + "*" + height).queryParam("scale", 1)
                    .queryParam("key", properties.amap().apiKey()).build()).retrieve().toEntity(byte[].class);
            byte[] bytes = response.getBody();
            if (response.getHeaders().getContentType() != null
                    && "image".equals(response.getHeaders().getContentType().getType()) && bytes != null
                    && bytes.length >= 8 && bytes[0] == (byte) 0x89 && bytes[1] == 'P') return Optional.of(bytes);
        } catch (RestClientException failure) {
            // Provider errors can contain the key in the URL. Expose only unavailability.
        }
        return Optional.empty();
    }

    private static void check(JsonNode data) {
        if (data == null || !"1".equals(data.path("status").asText())) throw new IllegalStateException("map unavailable");
    }

    private static Gcj02Transform.LngLat coordinates(String value) {
        String[] parts = value.split(",", -1);
        if (parts.length != 2) return null;
        try {
            double longitude = Double.parseDouble(parts[0]), latitude = Double.parseDouble(parts[1]);
            return valid(longitude, latitude) ? new Gcj02Transform.LngLat(longitude, latitude) : null;
        } catch (NumberFormatException failure) { return null; }
    }

    static boolean valid(double longitude, double latitude) {
        return Double.isFinite(longitude) && Double.isFinite(latitude)
                && Math.abs(longitude) <= 180 && Math.abs(latitude) <= 85;
    }
}
