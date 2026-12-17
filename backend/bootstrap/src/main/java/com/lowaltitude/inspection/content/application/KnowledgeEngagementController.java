package com.lowaltitude.inspection.content.application;

import java.util.UUID;

import com.lowaltitude.inspection.content.application.KnowledgeEngagementService.Action;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public final class KnowledgeEngagementController {
    private static final String ARTICLE = "/api/v1/content/articles/{articleId}";
    private final KnowledgeEngagementService service;

    public KnowledgeEngagementController(KnowledgeEngagementService service) {
        this.service = service;
    }

    @GetMapping(ARTICLE + "/engagement")
    public ContentKnowledgeEngagementView get(Authentication authentication, @PathVariable UUID articleId,
                                               @RequestParam(required = false) String cityCode) {
        return service.get(articleId, cityCode, ContentSubjects.viewer(authentication));
    }

    @PutMapping(ARTICLE + "/read")
    public ContentKnowledgeEngagementView read(Authentication authentication, @PathVariable UUID articleId,
                                                @RequestParam(required = false) String cityCode) {
        return service.update(articleId, cityCode, ContentSubjects.actor(authentication), Action.READ);
    }

    @PutMapping(ARTICLE + "/like")
    public ContentKnowledgeEngagementView like(Authentication authentication, @PathVariable UUID articleId,
                                                @RequestParam(required = false) String cityCode) {
        return service.update(articleId, cityCode, ContentSubjects.actor(authentication), Action.LIKE);
    }

    @DeleteMapping(ARTICLE + "/like")
    public ContentKnowledgeEngagementView unlike(Authentication authentication, @PathVariable UUID articleId,
                                                  @RequestParam(required = false) String cityCode) {
        return service.update(articleId, cityCode, ContentSubjects.actor(authentication), Action.UNLIKE);
    }
}
