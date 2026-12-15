package com.lowaltitude.inspection.platform.map;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.lang.reflect.Method;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.RecordComponent;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.yaml.snakeyaml.Yaml;

/** contracts/openapi-platform-resources.yaml 里的逆地理编码和 PlatformMapRegeoController 逐项对照。 */
class PlatformResourcesOpenApiContractTest {

    private static final String PATH = "/api/v1/platform/map/regeo";

    @Test
    void contractVersionAndCoordinateSystemAreStated() throws IOException {
        Map<String, Object> spec = root(text());
        Map<String, Object> info = map(spec.get("info"));
        assertThat(info.get("version")).isEqualTo("1.5.0");
        assertThat(map(spec.get("paths")))
                .containsKeys(PATH, "/api/v1/account/agreement-consent", "/api/v1/platform/map/preview", "/api/v1/platform/map/search")
                .doesNotContainKey("/api/v1/experience/play-games");
        assertThat((String) info.get("description")).contains("WGS84").contains("GCJ-02");
    }

    @Test
    void regeoRouteMatchesTheController() throws Exception {
        Method method = Arrays.stream(PlatformMapRegeoController.class.getDeclaredMethods())
                .filter(candidate -> candidate.isAnnotationPresent(GetMapping.class))
                .findFirst().orElseThrow();
        assertThat(method.getAnnotation(GetMapping.class).value()).containsExactly(PATH);
        List<String> implemented = Arrays.stream(method.getParameters())
                .map(parameter -> parameter.getAnnotation(RequestParam.class) == null ? null : parameter.getName())
                .toList();

        Map<String, Object> get = map(map(map(root(text()).get("paths")).get(PATH)).get("get"));
        assertThat(get).doesNotContainKey("security");
        assertThat(get).doesNotContainKey("requestBody");
        List<Map<String, Object>> parameters = list(get.get("parameters"));
        assertThat(parameters).extracting(parameter -> parameter.get("name"))
                .containsExactlyInAnyOrderElementsOf(implemented);
        assertThat(parameters).allSatisfy(parameter -> {
            assertThat(parameter.get("in")).isEqualTo("query");
            assertThat(parameter.get("required")).isEqualTo(true);
            assertThat(map(parameter.get("schema")).get("type")).isEqualTo("number");
        });
        Map<String, Object> responses = map(get.get("responses"));
        assertThat(responses.keySet()).containsExactlyInAnyOrder("200", "204", "400");

        assertThat(((ParameterizedType) method.getGenericReturnType()).getActualTypeArguments()[0])
                .isEqualTo(PlatformMapRegeoController.MapAddressView.class);
        Map<String, Object> schema = map(map(map(map(responses.get("200")).get("content"))
                .get("application/json")).get("schema"));
        List<String> fields = Arrays.stream(PlatformMapRegeoController.MapAddressView.class.getRecordComponents())
                .map(RecordComponent::getName).toList();
        assertThat(schema.get("additionalProperties")).isEqualTo(false);
        assertThat(map(schema.get("properties")).keySet()).containsExactlyInAnyOrderElementsOf(fields);
        assertThat(list(schema.get("required"))).containsExactlyInAnyOrderElementsOf(fields);
        Map<String, Object> properties = map(schema.get("properties"));
        assertThat(map(properties.get("formattedAddress")).get("type")).isEqualTo("string");
        for (String nullable : List.of("cityCode", "province", "city", "district", "street")) {
            assertThat(map(properties.get(nullable)).get("type")).as(nullable).isEqualTo(List.of("string", "null"));
        }
    }

    private static String text() throws IOException {
        return Files.readString(Path.of("..", "..", "contracts", "openapi-platform-resources.yaml"));
    }

    private static Map<String, Object> root(String text) {
        return new Yaml().load(text);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object value) {
        return (Map<String, Object>) value;
    }

    @SuppressWarnings("unchecked")
    private static <T> List<T> list(Object value) {
        return (List<T>) value;
    }
}
