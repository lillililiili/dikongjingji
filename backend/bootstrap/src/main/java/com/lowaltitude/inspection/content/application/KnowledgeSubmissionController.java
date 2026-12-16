package com.lowaltitude.inspection.content.application;

import java.util.UUID;

import com.lowaltitude.inspection.ops.OpsActors;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** contracts/openapi-knowledge-submission.yaml。用户端只操作本人投稿，运营端每次校验平台运营身份。 */
@RestController
public final class KnowledgeSubmissionController {
    static final String MINE = "/api/v1/content/knowledge-submissions";
    static final String REVIEW = "/api/v1/ops/content/knowledge-submissions";
    private final KnowledgeSubmissionService service;
    private final OpsActors actors;

    public KnowledgeSubmissionController(KnowledgeSubmissionService service, OpsActors actors) {
        this.service = service;
        this.actors = actors;
    }

    @PostMapping(MINE)
    public ResponseEntity<KnowledgeSubmissionService.View> submit(
            Authentication authentication, @RequestHeader("Idempotency-Key") UUID key,
            @RequestBody KnowledgeSubmissionService.Draft input) {
        var result = service.submit(ContentSubjects.actor(authentication), key, input);
        return ResponseEntity.status(result.created() ? 201 : 200).body(result.submission());
    }

    @GetMapping(MINE + "/mine")
    public KnowledgeSubmissionService.Page mine(Authentication authentication,
            @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int size) {
        return service.mine(ContentSubjects.actor(authentication), page, size);
    }

    @DeleteMapping(MINE + "/{submissionId}")
    public KnowledgeSubmissionService.View withdraw(Authentication authentication, @PathVariable UUID submissionId) {
        return service.withdraw(ContentSubjects.actor(authentication), submissionId);
    }

    @GetMapping(REVIEW)
    public KnowledgeSubmissionService.Page review(Authentication authentication,
            @RequestParam(required = false) String status, @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size) {
        actors.operator(authentication);
        return service.reviewList(status, page, size);
    }

    @PostMapping(REVIEW + "/{submissionId}/approve")
    public KnowledgeSubmissionService.View approve(Authentication authentication, @PathVariable UUID submissionId) {
        return service.approve(submissionId, actors.operator(authentication).accountId());
    }

    @PostMapping(REVIEW + "/{submissionId}/reject")
    public KnowledgeSubmissionService.View reject(Authentication authentication, @PathVariable UUID submissionId,
                                                   @RequestBody Rejection request) {
        return service.reject(submissionId, request.reason(), actors.operator(authentication).accountId());
    }

    @PostMapping(REVIEW + "/{submissionId}/remove")
    public KnowledgeSubmissionService.View remove(Authentication authentication, @PathVariable UUID submissionId) {
        return service.remove(submissionId, actors.operator(authentication).accountId());
    }

    record Rejection(String reason) {}
}
