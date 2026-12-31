package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.CircleOpsViews.*;

import com.lowaltitude.inspection.ops.OpsActors;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 飞行圈管理，平台客服不能读取待审稿、举报人或其他圈内档案。 */
@RestController
@RequestMapping("/api/v1/ops/content/circle")
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public final class CircleOpsController {
    private final OpsActors actors;
    private final CircleOpsService service;
    private final CircleOpsModeration moderation;

    CircleOpsController(OpsActors actors, CircleOpsService service, CircleOpsModeration moderation) {
        this.actors = actors;
        this.service = service;
        this.moderation = moderation;
    }

    @GetMapping
    public Queue queue(Authentication auth,
                       @RequestParam(defaultValue = "posts") String tab,
                       @RequestParam(defaultValue = "") String status,
                       @RequestParam(defaultValue = "") String category,
                       @RequestParam(defaultValue = "") String keyword,
                       @RequestParam(defaultValue = "1") int page,
                       @RequestParam(defaultValue = "15") int size) {
        actors.operator(auth);
        return service.queue(tab, status, category, keyword, page, size);
    }

    @GetMapping("/posts/{id}")
    public Detail detail(Authentication auth, @PathVariable UUID id,
                         @RequestParam(defaultValue = "1") int page,
                         @RequestParam(defaultValue = "15") int size) {
        actors.operator(auth);
        return service.detail(id, page, size);
    }

    @GetMapping("/pending")
    public Pending pending(Authentication auth) {
        actors.operator(auth);
        return service.pending();
    }

    @PostMapping
    public Result moderate(Authentication auth, @RequestBody Command command) {
        var actor = actors.operator(auth);
        return moderation.apply(command, actor.accountId(), actor.displayName());
    }
}
