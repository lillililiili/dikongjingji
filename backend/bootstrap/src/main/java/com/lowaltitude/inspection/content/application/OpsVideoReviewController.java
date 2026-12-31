package com.lowaltitude.inspection.content.application;

import java.util.UUID;

import com.lowaltitude.inspection.ops.OpsActors;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 运营端“视频审核”（契约 contracts/openapi-ops-video-review.yaml 1.0.0）：用户投稿的视频先审后发。只给平台运营。
 */
@RestController
public final class OpsVideoReviewController {

    private static final String SUBMISSIONS = "/api/v1/ops/content/video-submissions";
    private static final String SUBMISSION = SUBMISSIONS + "/{submissionId}";

    private final ContentVideoSubmissionService service;
    private final OpsActors actors;

    public OpsVideoReviewController(ContentVideoSubmissionService service, OpsActors actors) {
        this.service = service;
        this.actors = actors;
    }

    @GetMapping(SUBMISSIONS)
    public OpsVideoSubmissionPageView submissions(
            Authentication authentication,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) UUID articleId,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        actors.operator(authentication);
        return service.reviewList(status, articleId, page, size);
    }

    @PostMapping(SUBMISSION + "/approve")
    public OpsVideoSubmissionView approve(Authentication authentication, @PathVariable UUID submissionId) {
        return service.approve(submissionId, actors.operator(authentication).accountId());
    }

    @PostMapping(SUBMISSION + "/reject")
    public OpsVideoSubmissionView reject(Authentication authentication, @PathVariable UUID submissionId,
                                         @RequestBody RejectRequest request) {
        return service.reject(submissionId, request.reason(), actors.operator(authentication).accountId());
    }

    @PostMapping(SUBMISSION + "/remove")
    public OpsVideoSubmissionView remove(Authentication authentication, @PathVariable UUID submissionId) {
        return service.remove(submissionId, actors.operator(authentication).accountId());
    }

    record RejectRequest(String reason) {
    }
}
