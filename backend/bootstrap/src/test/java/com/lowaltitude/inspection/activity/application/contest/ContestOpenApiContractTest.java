package com.lowaltitude.inspection.activity.application.contest;

import static org.assertj.core.api.Assertions.assertThat;

import com.lowaltitude.inspection.activity.application.ContestEntryController;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.RequestMapping;
import org.yaml.snakeyaml.Yaml;

class ContestOpenApiContractTest {
    @Test
    void everyRouteMatchesItsAudienceAndAuthentication() throws IOException {
        var documented = new TreeMap<String, Boolean>();
        for (var file : List.of("openapi-contests.yaml", "openapi-ops-contests.yaml")) {
            Map<String, Object> doc = new Yaml().load(Files.readString(Path.of("..","..","contracts",file)));
            assertThat(doc).containsKey("security");
            ((Map<?, ?>)doc.get("paths")).forEach((path, methods) -> {
                var url = path.toString();
                assertThat(url.startsWith("/api/v1/ops/")).isEqualTo(file.contains("-ops-"));
                ((Map<?, ?>)methods).forEach((method, spec) -> {
                    var route = method.toString().toUpperCase(Locale.ROOT) + " " + url;
                    assertThat(documented.put(route, !List.of().equals(((Map<?,?>)spec).get("security")))).isNull();
                });
            });
        }
        var actual = new TreeMap<String, Boolean>();
        for (var type : List.of(ContestController.class, ContestEntryController.class)) {
            for (var method : type.getDeclaredMethods()) {
                var mapping = AnnotatedElementUtils.findMergedAnnotation(method, RequestMapping.class);
                if (mapping == null) continue;
                boolean loggedIn = Arrays.asList(method.getParameterTypes()).contains(Authentication.class);
                for (var path : mapping.path()) {
                    var marker = path.indexOf("{action:");
                    var routes = marker < 0 ? List.of(path) : Arrays.stream(
                            path.substring(marker + 8, path.length() - 1).split("[|]"))
                            .map(action -> path.substring(0, marker) + action).toList();
                    for (var url : routes) actual.put(mapping.method()[0] + " " + url, loggedIn);
                }
            }
        }
        assertThat(actual).isEqualTo(documented);
    }
}
