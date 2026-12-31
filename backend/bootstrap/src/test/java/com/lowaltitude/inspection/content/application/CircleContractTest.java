package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import java.lang.reflect.RecordComponent;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.Test;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.RequestMapping;
import org.yaml.snakeyaml.Yaml;

class CircleContractTest {
    private static final String BASE = "/api/v1/circle/";

    @Test
    void onlyTheDocumentedReadRoutesArePublicAndManagementNeverAcceptsAGrant() throws Exception {
        Map<String, Object> doc = new Yaml().load(Files.readString(Path.of("..", "..", "contracts", "openapi-circle.yaml")));
        assertThat(doc.get("security")).isEqualTo(List.of(Map.of("bearerAuth", List.of())));
        var operations = new HashSet<String>();
        var guests = new HashSet<String>();
        map(doc.get("paths")).forEach((path, verbs) -> map(verbs).forEach((verb, op) -> {
            String route = verb.toUpperCase(Locale.ROOT) + " " + path;
            operations.add(route);
            var operation = map(op);
            if (operation.containsKey("security")) guests.add(route);
            var parameters = (List<?>) operation.get("parameters");
            assertThat(parameters.contains(Map.of("$ref", "#/components/parameters/Identity"))).as(route).isTrue();
            assertThat(parameters.contains(Map.of("$ref", "#/components/parameters/Grant"))).as(route)
                    .isEqualTo(!path.equals(BASE + "me") && !path.equals(BASE + "link"));
        }));
        assertThat(guests).containsExactlyInAnyOrder("GET " + BASE + "feed", "GET " + BASE + "post",
                "GET " + BASE + "profile", "GET " + BASE + "media/{id}");
        var actual = new HashSet<String>();
        for (var controller : List.of(CircleController.class, CircleMediaController.class, CircleLinkController.class)) {
            var prefix = controller.getAnnotation(RequestMapping.class);
            for (var method : controller.getDeclaredMethods()) {
                var mapping = AnnotatedElementUtils.findMergedAnnotation(method, RequestMapping.class);
                if (mapping == null) continue;
                String path = (prefix == null ? "" : prefix.value()[0]) + mapping.value()[0];
                if (!path.startsWith(BASE)) continue; // 运营媒体另有契约
                String verb = mapping.method()[0].name() + " ";
                if (path.startsWith(BASE + "{list:")) {
                    for (String list : path.substring((BASE + "{list:").length(), path.length() - 1).split("\\|")) {
                        actual.add(verb + BASE + list);
                    }
                } else actual.add(verb + path);
            }
        }
        assertThat(operations).isEqualTo(actual);
        var schemas = map(map(doc.get("components")).get("schemas"));
        for (var record : List.of(Circle.Profile.class, Circle.Home.class, Circle.Post.class, Circle.Feed.class,
                Circle.Detail.class, Circle.EditProfile.class, Circle.Comment.class, Circle.Action.class, Circle.Save.class,
                Circle.Reply.class, Circle.Category.class, Circle.People.class, CircleInbox.Inbox.class, CircleInbox.Chat.class,
                CircleInbox.Notice.class, CircleInbox.Message.class, CircleInbox.Send.class, CircleInbox.Mark.class,
                CircleInbox.Counts.class, CircleInbox.ThreadView.class, CircleLinkController.Request.class,
                CircleLinkController.Result.class, CircleLinkController.State.class)) {
            String key = switch (record.getSimpleName()) {
                case "ThreadView" -> "Thread";
                case "Request" -> "LinkAction";
                case "State" -> "LinkState";
                case "Result" -> "LinkResult";
                default -> record.getSimpleName();
            };
            assertThat(map(map(schemas.get(key)).get("properties")).keySet()).as(key).containsExactlyInAnyOrderElementsOf(
                    Arrays.stream(record.getRecordComponents()).map(RecordComponent::getName).toList());
        }
    }

    @Test
    void grantIsAnExplicitChoiceAndMustRemainValidOnEveryUse() {
        var raw = mock(CircleIdentity.class);
        var links = mock(CircleLinkService.class);
        var request = new MockHttpServletRequest();
        var session = new CircleSession(raw, links, request);
        var auth = mock(Authentication.class);
        var personal = new CircleIdentity.Actor(UUID.randomUUID(), false, false);
        var work = new CircleIdentity.Actor(UUID.randomUUID(), true, true);
        var grant = UUID.randomUUID();
        when(raw.viewer(auth, "PILOT")).thenReturn(work);
        when(raw.viewer(auth, "CUSTOMER")).thenReturn(personal);
        assertThat(session.require(auth, "PILOT")).isEqualTo(work);
        assertThat(session.viewer(null, null)).isNull();
        assertThatThrownBy(() -> session.require(null, null)).isInstanceOf(ContentException.class);
        request.addHeader("X-Circle-Grant", "1-1-1-1-1");
        assertThatThrownBy(() -> session.viewer(auth, "PILOT")).isInstanceOf(OpsException.class);
        request.removeHeader("X-Circle-Grant");
        request.addHeader("X-Circle-Grant", grant.toString());
        assertThatThrownBy(() -> session.viewer(null, null)).isInstanceOf(OpsException.class);
        assertThatThrownBy(() -> session.require(auth, "CUSTOMER")).isInstanceOf(OpsException.class);
        verifyNoInteractions(links);
        when(links.resolve(auth, work, grant)).thenReturn(personal).thenThrow(CircleLinkController.Error.GRANT_INVALID.failure());
        assertThat(session.require(auth, "PILOT")).isEqualTo(personal);
        assertThatThrownBy(() -> session.viewer(auth, "PILOT")).isInstanceOf(OpsException.class);
        request.addHeader("X-Circle-Grant", grant.toString());
        assertThatThrownBy(() -> session.require(auth, "PILOT")).isInstanceOf(OpsException.class);
        verify(links, times(2)).resolve(auth, work, grant);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object value) {
        return (Map<String, Object>) value;
    }
}
