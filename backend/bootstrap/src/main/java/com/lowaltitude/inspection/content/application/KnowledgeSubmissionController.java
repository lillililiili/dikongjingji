package com.lowaltitude.inspection.content.application;

import java.util.UUID;

import com.lowaltitude.inspection.ops.OpsActors;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.multipart.MultipartFile;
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

    @GetMapping(MINE + "/drafts")
    public Drafts drafts(Authentication authentication) {
        return new Drafts(service.drafts(ContentSubjects.actor(authentication)));
    }

    @PutMapping(MINE + "/drafts/{id}")
    public KnowledgeSubmissionService.Saved save(Authentication authentication, @PathVariable UUID id,
                                                 @RequestBody KnowledgeSubmissionService.Draft draft) {
        return service.saveDraft(ContentSubjects.actor(authentication), id, draft);
    }

    @DeleteMapping(MINE + "/drafts/{id}")
    public ResponseEntity<Void> discard(Authentication authentication, @PathVariable UUID id, @RequestParam int revision) {
        service.discard(ContentSubjects.actor(authentication), id, revision);
        return ResponseEntity.noContent().build();
    }

    @GetMapping(MINE + "/{submissionId}/revise")
    public KnowledgeSubmissionService.Draft revise(Authentication authentication, @PathVariable UUID submissionId) {
        return service.rejected(ContentSubjects.actor(authentication), submissionId);
    }

    @PostMapping(value = MINE + "/proofs", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Proof> uploadProof(Authentication authentication, @RequestParam MultipartFile file) {
        var actor = ContentSubjects.actor(authentication);
        ContentVideoSubmissionService.requireAccount(actor);
        return ResponseEntity.status(201).cacheControl(CacheControl.noStore())
                .body(new Proof(service.uploadProof(actor, KnowledgeProofImage.encode(file))));
    }

    @GetMapping(value = REVIEW + "/{submissionId}/proof", produces = MediaType.IMAGE_JPEG_VALUE)
    public ResponseEntity<byte[]> proof(Authentication authentication, @PathVariable UUID submissionId) {
        actors.operator(authentication);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.IMAGE_JPEG).body(service.reviewProof(submissionId));
    }

    record Drafts(java.util.List<KnowledgeSubmissionService.Saved> items) {}
    record Proof(UUID proofId) {}
    record Approval(boolean checked) {}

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
            @RequestParam(required = false) String status, @RequestParam(required = false) UUID articleId,
            @RequestParam(required = false) String keyword, @RequestParam(required = false) String category,
            @RequestParam(required = false) String source, @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size) {
        actors.operator(authentication);
        return service.reviewList(status, articleId, keyword, category, source, page, size);
    }

    @PostMapping(REVIEW + "/{submissionId}/approve")
    public KnowledgeSubmissionService.View approve(Authentication authentication, @PathVariable UUID submissionId,
                                                   @RequestBody(required = false) Approval approval) {
        return service.approve(submissionId, actors.operator(authentication).accountId(), approval != null && approval.checked());
    }

    @PostMapping(REVIEW + "/{submissionId}/reject")
    public KnowledgeSubmissionService.View reject(Authentication authentication, @PathVariable UUID submissionId,
                                                   @RequestBody Rejection request) {
        return service.reject(submissionId, request.reason(), actors.operator(authentication).accountId());
    }

    @PostMapping(REVIEW + "/{submissionId}/remove")
    public KnowledgeSubmissionService.View remove(Authentication authentication, @PathVariable UUID submissionId,
                                                   @RequestBody Rejection request) {
        return service.remove(submissionId, request.reason(), actors.operator(authentication).accountId());
    }

    record Rejection(String reason) {}
}
