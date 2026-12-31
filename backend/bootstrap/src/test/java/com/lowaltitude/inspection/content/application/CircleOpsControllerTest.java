package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.CircleOpsViews.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.lowaltitude.inspection.ops.OpsTestSupport;
import java.lang.reflect.RecordComponent;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.RequestMapping;
import org.yaml.snakeyaml.Yaml;

import static org.assertj.core.api.Assertions.assertThat;

class CircleOpsControllerTest {
    private static final String BASE = "/api/v1/ops/content/circle";
    private final CircleOpsService service = mock(CircleOpsService.class);
    private final CircleOpsModeration moderation = mock(CircleOpsModeration.class);
    private final MockMvc mvc = OpsTestSupport.mockMvc(new CircleOpsController(OpsTestSupport.actors(), service, moderation));

    @Test void contractMatchesSecuredActionsAndDoesNotExposePrivateThreadIds() throws Exception {
        Path contract = Path.of("contracts", "openapi-ops-circle.yaml");
        if (!Files.isRegularFile(contract)) contract = Path.of("..", "..").resolve(contract);
        Map<String, Object> doc = new Yaml().load(Files.readString(contract));
        var paths = map(doc.get("paths"));
        Set<String> expected = new HashSet<>();
        paths.forEach((path, endpoints) -> map(endpoints).forEach((verb, operation) -> {
            assertThat(map(operation).get("security")).isEqualTo(List.of(Map.of("bearerAuth", List.of())));
            if (path.startsWith(BASE)) expected.add(verb.toUpperCase(java.util.Locale.ROOT) + " " + path);
        }));
        Set<String> actual = new HashSet<>();
        String base = CircleOpsController.class.getAnnotation(RequestMapping.class).value()[0];
        for (var method : CircleOpsController.class.getDeclaredMethods()) {
            var route = AnnotatedElementUtils.findMergedAnnotation(method, RequestMapping.class);
            if (route != null) actual.add(route.method()[0] + " " + base + (route.value().length == 0 ? "" : route.value()[0]));
        }
        assertThat(actual).isEqualTo(expected);
        var media = map(map(paths.get("/api/v1/ops/circle/media/{id}")).get("get"));
        assertThat(map(media.get("responses"))).containsKeys("200", "206", "416");
        var schemas = map(map(doc.get("components")).get("schemas"));
        for (Class<?> dto : List.of(Post.class, Category.class, Author.class, User.class, Comment.class,
                Report.class, Change.class, Command.class, Queue.class, Detail.class)) {
            var fields = fields(map(schemas.get(dto.getSimpleName())), schemas);
            assertThat(fields).as(dto.getSimpleName()).containsExactlyInAnyOrderElementsOf(
                    Arrays.stream(dto.getRecordComponents()).map(RecordComponent::getName).toList());
            assertThat(fields).doesNotContain("accountId", "messageId", "loginName", "phone", "organizationId");
        }
    }

    private static Set<String> fields(Map<String,Object> schema, Map<String,Object> schemas) {
        Set<String> result = new HashSet<>();
        if (schema.containsKey("properties")) result.addAll(map(schema.get("properties")).keySet());
        if (schema.get("$ref") instanceof String ref) result.addAll(fields(map(schemas.get(ref.substring(ref.lastIndexOf('/') + 1))), schemas));
        if (schema.get("allOf") instanceof List<?> clauses) {
            for (Object item : clauses) result.addAll(fields(map(item), schemas));
        }
        return result;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object value) {
        return (Map<String, Object>) value;
    }

    @Test void onlyPlatformOperatorsCanReadReportsOrModerate() throws Exception {
        for (var user : List.of(OpsTestSupport.support(), OpsTestSupport.provider(),
                OpsTestSupport.signedIn(UUID.randomUUID(), "PLATFORM_OPERATOR"))) {
            mvc.perform(get(BASE).principal(user)).andExpect(status().isForbidden());
            mvc.perform(get(BASE + "/pending").principal(user)).andExpect(status().isForbidden());
            mvc.perform(get(BASE + "/posts/" + UUID.randomUUID()).principal(user)).andExpect(status().isForbidden());
            mvc.perform(post(BASE).principal(user).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"id\":\"SHARE\",\"version\":1,\"action\":\"CATEGORY\",\"value\":false}"))
                    .andExpect(status().isForbidden());
        }
        verifyNoInteractions(service, moderation);
    }

    @Test void bindsTheModeratorToTheSessionAndUsesServerPagination() throws Exception {
        when(service.pending()).thenReturn(new Pending(1, 3));
        mvc.perform(get(BASE + "/pending").principal(OpsTestSupport.operator()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.circleReviews").value(1))
                .andExpect(jsonPath("$.circleReports").value(3));
        when(service.queue("reports","OPEN","","",2,15))
                .thenReturn(new Queue(List.of(),2,15,3,false,List.of(),1,3));
        mvc.perform(get(BASE + "?tab=reports&status=OPEN&page=2").principal(OpsTestSupport.operator()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.reported").value(3));
        when(moderation.apply(any(), eq(OpsTestSupport.OPERATOR_ID), anyString())).thenReturn(new Result(true));
        mvc.perform(post(BASE).principal(OpsTestSupport.operator()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"id\":\"TECH\",\"action\":\"CATEGORY\",\"version\":2,\"value\":true,\"label\":\"交流\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.ok").value(true));
        verify(moderation).apply(eq(new Command("TECH", "CATEGORY", 2, true, null, "交流")),
                eq(OpsTestSupport.OPERATOR_ID), anyString());
    }
}
