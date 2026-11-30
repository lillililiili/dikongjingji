package com.lowaltitude.inspection.platform.map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicReference;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** 用 JDK 自带的 HttpServer 当高德，走 PlatformMapConfiguration 装出来的真适配器（真超时）。 */
class AmapMapGeocoderTest {

    private static final String SUCCESS = """
            {"status":"1","info":"OK","infocode":"10000","regeocode":{
              "formatted_address":"山东省东营市东营区府前街道府前大街55号",
              "addressComponent":{"province":"山东省","city":"东营市","citycode":"0546","district":"东营区",
                "adcode":"370502","township":"府前街道",
                "streetNumber":{"street":"府前大街","number":"55号","direction":"东","distance":"20"}}}}
            """;

    private HttpServer server;
    private final List<String> queries = new CopyOnWriteArrayList<>();
    private final AtomicReference<String> body = new AtomicReference<>(SUCCESS);
    private volatile long delayMillis;

    @BeforeEach
    void startFakeAmap() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v3/geocode/regeo", exchange -> {
            queries.add(exchange.getRequestURI().getRawQuery());
            try {
                Thread.sleep(delayMillis);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
            byte[] bytes = body.get().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json;charset=UTF-8");
            try {
                exchange.sendResponseHeaders(200, bytes.length);
                try (OutputStream out = exchange.getResponseBody()) {
                    out.write(bytes);
                }
            } catch (IOException clientGone) {
                // 超时用例里客户端先走了。
            }
        });
        server.start();
    }

    @AfterEach
    void stopFakeAmap() {
        server.stop(0);
    }

    @Test
    void sendsGcj02LocationAndKeyAndMapsTheAddress() {
        MapGeocoder geocoder = geocoder(Duration.ofSeconds(3), adcode -> Optional.of("370500"));

        Optional<MapGeocoder.Address> address = geocoder.reverse(116.3912757, 39.906217);

        assertThat(address).contains(new MapGeocoder.Address(
                "山东省东营市东营区府前街道府前大街55号", "370500", "山东省", "东营市", "东营区", "府前大街55号"));
        Map<String, String> query = parse(queries.getFirst());
        assertThat(query).containsEntry("key", "server-side-key");
        String[] location = query.get("location").split(",");
        // 发出去的是换算后的 GCJ-02，保留 6 位小数。
        Gcj02Transform.LngLat gcj = Gcj02Transform.fromWgs84(116.3912757, 39.906217);
        assertThat(query.get("location"))
                .isEqualTo(String.format(java.util.Locale.ROOT, "%.6f,%.6f", gcj.longitude(), gcj.latitude()));
        assertThat(Double.parseDouble(location[0]) - 116.3912757).isBetween(0.006, 0.0065);
        assertThat(Double.parseDouble(location[1]) - 39.906217).isBetween(0.0012, 0.0016);
    }

    @Test
    void givesNoCityCodeWhenThePlatformDirectoryDoesNotKnowTheCity() {
        body.set("""
                {"status":"1","infocode":"10000","regeocode":{"formatted_address":"北京市东城区东华门街道天安门",
                  "addressComponent":{"province":"北京市","city":[],"district":"东城区","adcode":"110101",
                    "streetNumber":{"street":[],"number":[]}}}}
                """);
        MapGeocoder geocoder = geocoder(Duration.ofSeconds(3), PlatformCityCodeResolver.none());

        assertThat(geocoder.reverse(116.3912757, 39.906217)).contains(new MapGeocoder.Address(
                "北京市东城区东华门街道天安门", null, "北京市", "北京市", "东城区", null));
    }

    @Test
    void returnsEmptyWhenAmapReportsAFailure() {
        body.set("""
                {"status":"0","info":"INVALID_USER_KEY","infocode":"10001"}
                """);

        assertThat(geocoder(Duration.ofSeconds(3), PlatformCityCodeResolver.none()).reverse(118.6749, 37.4347))
                .isEmpty();
    }

    @Test
    void returnsEmptyWhenAmapHasNoAddressForThePoint() {
        body.set("""
                {"status":"1","infocode":"10000","regeocode":{"formatted_address":[],"addressComponent":{}}}
                """);

        assertThat(geocoder(Duration.ofSeconds(3), PlatformCityCodeResolver.none()).reverse(122.5, 30.1))
                .isEmpty();
    }

    @Test
    void returnsEmptyWhenAmapIsTooSlow() {
        delayMillis = 1_500;

        long started = System.nanoTime();
        Optional<MapGeocoder.Address> address =
                geocoder(Duration.ofMillis(300), PlatformCityCodeResolver.none()).reverse(118.6749, 37.4347);

        assertThat(address).isEmpty();
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofMillis(1_400));
    }

    @Test
    void noneProviderNeverCallsAnyone() {
        MapGeocoder geocoder = new PlatformMapConfiguration().mapGeocoder(
                new PlatformMapProperties(PlatformMapProperties.Provider.NONE, amap(Duration.ofSeconds(3), "")),
                PlatformCityCodeResolver.none());

        assertThat(geocoder.reverse(118.6749, 37.4347)).isEmpty();
        assertThat(queries).isEmpty();
    }

    @Test
    void amapProviderWithoutAKeyDoesNotStart() {
        assertThatThrownBy(() -> new PlatformMapConfiguration().mapGeocoder(
                new PlatformMapProperties(PlatformMapProperties.Provider.AMAP, amap(Duration.ofSeconds(3), " ")),
                PlatformCityCodeResolver.none()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("platform.map.amap.api-key");
    }

    private MapGeocoder geocoder(Duration readTimeout, PlatformCityCodeResolver cityCodes) {
        return new PlatformMapConfiguration().mapGeocoder(
                new PlatformMapProperties(PlatformMapProperties.Provider.AMAP, amap(readTimeout, "server-side-key")),
                cityCodes);
    }

    private PlatformMapProperties.Amap amap(Duration readTimeout, String key) {
        return new PlatformMapProperties.Amap(
                URI.create("http://127.0.0.1:" + server.getAddress().getPort()),
                key,
                Duration.ofSeconds(1),
                readTimeout);
    }

    private static Map<String, String> parse(String rawQuery) {
        Map<String, String> values = new LinkedHashMap<>();
        for (String part : rawQuery.split("&")) {
            String[] pair = part.split("=", 2);
            values.put(URLDecoder.decode(pair[0], StandardCharsets.UTF_8),
                    pair.length > 1 ? URLDecoder.decode(pair[1], StandardCharsets.UTF_8) : "");
        }
        return values;
    }
}
