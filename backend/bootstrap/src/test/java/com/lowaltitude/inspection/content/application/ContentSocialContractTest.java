package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.ContentSocial.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.lang.reflect.RecordComponent;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import com.lowaltitude.inspection.identity.domain.IdentityProfile;
import com.lowaltitude.inspection.ops.OpsActors;
import org.junit.jupiter.api.Test;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.RequestMapping;
import org.yaml.snakeyaml.Yaml;

class ContentSocialContractTest {
    private static final String BASE = "/api/v1/content/social/";

    @Test
    void allRoutesAndResponseFieldsAreDocumentedAndOnlyThreeGetRoutesAllowGuests() throws Exception {
        var contract = Path.of("..","..","contracts","openapi-content-social.yaml");
        Map<String,Object> doc = new Yaml().load(Files.readString(contract));
        var paths = map(doc.get("paths"));
        Set<String> expected = new HashSet<>(), actual = new HashSet<>(), publicRoutes = new HashSet<>();
        paths.forEach((path,methods) -> map(methods).forEach((method,operation) -> {
            String route = method.toUpperCase(java.util.Locale.ROOT) + " " + path;
            expected.add(route);
            if (map(operation).containsKey("security")) publicRoutes.add(route);
        }));
        for (var method : ContentSocialController.class.getDeclaredMethods()) {
            var mapping = AnnotatedElementUtils.findMergedAnnotation(method,RequestMapping.class);
            if (mapping != null) actual.add(mapping.method()[0] + " " + mapping.value()[0]);
        }
        assertThat(actual).isEqualTo(expected);
        assertThat(publicRoutes).containsExactlyInAnyOrder("GET "+BASE+"stats","GET "+BASE+"author","GET "+BASE+"comments");
        assertThat(doc.get("security")).isEqualTo(List.of(Map.of("bearerAuth", List.of())));
        var schemas = map(map(doc.get("components")).get("schemas"));
        for (Class<?> record : List.of(Stats.class,Totals.class,Work.class,Author.class,Comment.class,Comments.class,
                Reaction.class,Notice.class,Inbox.class,Unread.class,Entry.class,Queue.class,Action.class,Read.class)) {
            var fields = map(map(schemas.get(record.getSimpleName())).get("properties")).keySet();
            assertThat(fields).as(record.getSimpleName()).containsExactlyInAnyOrderElementsOf(
                    Arrays.stream(record.getRecordComponents()).map(RecordComponent::getName).toList());
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String,Object> map(Object value) {
        return (Map<String,Object>) value;
    }

    @Test
    void actorsComeFromTheSessionAndOnlyActivePlatformOperatorsCanSeeModeration() {
        var works = mock(ContentSocialService.class);
        var inbox = mock(ContentSocialNotifications.class);
        var ops = mock(ContentSocialModeration.class);
        var operator = UUID.randomUUID();
        var actors = new OpsActors(id -> operator.equals(id)
                ? Optional.of(new IdentityProfile(id,"运营",null,null)) : Optional.empty());
        var api = new ContentSocialController(works,inbox,ops,actors);
        var action = new Action("c:"+UUID.randomUUID(),"hide",0);
        var ids = List.of(UUID.randomUUID());

        assertThatThrownBy(() -> api.notifications(null,1,20)).isInstanceOf(ContentException.class);
        assertThatThrownBy(() -> api.read(null,new Read(ids))).isInstanceOf(ContentException.class);
        assertThatThrownBy(() -> api.post(null,null)).isInstanceOf(ContentException.class);
        for (String role : List.of("CUSTOMER","PLATFORM_SUPPORT","PROVIDER_OPERATOR","PLATFORM_OPERATOR")) {
            var auth = auth(UUID.randomUUID(),role);
            assertThatThrownBy(() -> api.list(auth,1,20,"","","")).isInstanceOf(AccessDeniedException.class);
            assertThatThrownBy(() -> api.moderate(auth,action)).isInstanceOf(AccessDeniedException.class);
        }
        verifyNoInteractions(works,ops,inbox);
        var user = UUID.randomUUID();
        when(inbox.read(user,ids)).thenReturn(new Unread(0));
        assertThat(api.read(auth(user,"CUSTOMER"),new Read(ids)).unread()).isZero();
        verify(inbox).read(user,ids);
        api.moderate(auth(operator,"PLATFORM_OPERATOR"),action);
        verify(ops).moderate(operator,action);
    }

    private static Authentication auth(UUID id,String role) {
        var actor = new CurrentSubject(id,Set.of(role),null,Set.of(),0);
        return UsernamePasswordAuthenticationToken.authenticated(actor,"",List.of());
    }
}
