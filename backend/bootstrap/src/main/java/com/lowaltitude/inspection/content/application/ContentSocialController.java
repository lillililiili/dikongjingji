package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.ContentSocial.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.ops.OpsActors;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class ContentSocialController {
    private static final String BASE = "/api/v1/content/social";
    private static final String OPS = "/api/v1/ops/content/social";
    private final ContentSocialService works;
    private final ContentSocialNotifications inbox;
    private final ContentSocialModeration moderation;
    private final OpsActors actors;

    ContentSocialController(ContentSocialService works, ContentSocialNotifications inbox,
                            ContentSocialModeration moderation, OpsActors actors) {
        this.works = works;
        this.inbox = inbox;
        this.moderation = moderation;
        this.actors = actors;
    }

    private static UUID viewer(Authentication auth) {
        var actor = ContentSubjects.viewer(auth);
        return actor == null ? null : actor.accountId();
    }

    private static UUID actor(Authentication auth) {
        return ContentSubjects.actor(auth).accountId();
    }

    @GetMapping(BASE + "/stats")
    Totals stats(Authentication auth, @RequestParam List<UUID> ids, @RequestParam String cityCode) {
        return works.stats(viewer(auth), ids, cityCode);
    }

    @GetMapping(BASE + "/author")
    Author author(Authentication auth, @RequestParam UUID articleId, @RequestParam String cityCode,
                  @RequestParam(defaultValue = "1") int page) {
        return works.author(viewer(auth), articleId, cityCode, page);
    }

    @PostMapping(BASE + "/follow")
    Author follow(Authentication auth, @RequestBody Follow input) {
        return works.follow(actor(auth), input);
    }

    @PostMapping(BASE + "/hide")
    Map<String, Boolean> hide(Authentication auth, @RequestBody Hide input) {
        return Map.of("hidden", works.hide(actor(auth), input));
    }

    @GetMapping(BASE + "/comments")
    Comments comments(Authentication auth, @RequestParam UUID articleId, @RequestParam String cityCode,
                      @RequestParam(defaultValue = "1") int page) {
        return works.comments(viewer(auth), articleId, cityCode, page);
    }

    @PostMapping(BASE + "/comments")
    Comment post(Authentication auth, @RequestBody Post input) {
        return works.post(actor(auth), input);
    }

    @PostMapping(BASE + "/reaction")
    Reaction like(Authentication auth, @RequestBody Like input) {
        return works.like(actor(auth), input);
    }

    @PostMapping(BASE + "/report")
    Map<String, String> report(Authentication auth, @RequestBody Report input) {
        return Map.of("reason", works.report(actor(auth), input));
    }

    @GetMapping(BASE + "/notifications")
    Inbox notifications(Authentication auth, @RequestParam(defaultValue = "1") int page,
                        @RequestParam(defaultValue = "30") int pageSize) {
        return inbox.list(actor(auth), page, pageSize);
    }

    @PostMapping(BASE + "/read")
    Unread read(Authentication auth, @RequestBody Read input) {
        return inbox.read(actor(auth), input.ids());
    }

    @GetMapping(OPS + "/moderation")
    Queue list(Authentication auth, @RequestParam(defaultValue = "1") int page,
               @RequestParam(defaultValue = "20") int pageSize, @RequestParam(defaultValue = "") String tab,
               @RequestParam(defaultValue = "") String keyword, @RequestParam(defaultValue = "") String subject) {
        actors.operator(auth);
        return moderation.list(page, pageSize, tab, keyword, subject);
    }

    @PostMapping(OPS + "/moderate")
    Map<String, Boolean> moderate(Authentication auth, @RequestBody Action input) {
        moderation.moderate(actors.operator(auth).accountId(), input);
        return Map.of("ok", true);
    }
}
