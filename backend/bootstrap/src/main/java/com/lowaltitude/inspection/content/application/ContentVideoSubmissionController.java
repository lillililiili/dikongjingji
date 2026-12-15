package com.lowaltitude.inspection.content.application;

import java.io.IOException;
import java.util.UUID;

import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import com.lowaltitude.inspection.ops.media.OpsMediaService.OpsMediaView;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * 用户发布视频，先审后发（契约 contracts/openapi-content.yaml 1.6.0）：上传视频和封面、提交投稿、“我的发布”、删掉自己的投稿。
 * 都要登录（任何账号）。上传和运营端用同一个素材存储（MP4 ≤ 50 MB，图片 ≤ 5 MB，按文件头认类型）。
 */
@RestController
public final class ContentVideoSubmissionController {

    private static final String SUBMISSIONS = "/api/v1/content/video-submissions";

    private final ContentVideoSubmissionService service;
    private final OpsMediaService media;

    public ContentVideoSubmissionController(ContentVideoSubmissionService service, OpsMediaService media) {
        this.service = service;
        this.media = media;
    }

    @PostMapping(path = "/api/v1/content/video-uploads", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ContentUploadView> upload(Authentication authentication,
                                                    @RequestPart("file") MultipartFile file) throws IOException {
        ContentActor actor = ContentSubjects.actor(authentication);
        if (file.isEmpty() || file.getSize() > OpsMediaService.MAX_VIDEO_BYTES) {
            throw new IllegalArgumentException("file size is invalid");
        }
        OpsMediaView uploaded = media.upload(file.getBytes(), new OpsActor(actor.accountId(), null));
        return ResponseEntity.status(201).body(new ContentUploadView(uploaded.url(), uploaded.kind().name(),
                uploaded.sizeBytes()));
    }

    /** 投稿：第一次 201，同一个幂等键带同样内容重放 200。 */
    @PostMapping(SUBMISSIONS)
    public ResponseEntity<ContentVideoSubmissionView> submit(
            Authentication authentication,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestBody SubmissionRequest request
    ) {
        ContentVideoSubmitted submitted = service.submit(ContentSubjects.actor(authentication), idempotencyKey,
                new ContentVideoSubmissionService.SubmissionDraft(request.cityCode(), request.title(), request.caption(),
                        request.videoUrl(), request.coverUrl(), request.durationSeconds(), request.orientation()));
        return ResponseEntity.status(submitted.created() ? 201 : 200).body(submitted.submission());
    }

    @GetMapping(SUBMISSIONS + "/mine")
    public ContentVideoSubmissionPageView mine(
            Authentication authentication,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return service.mine(ContentSubjects.actor(authentication), page, size);
    }

    @DeleteMapping(SUBMISSIONS + "/{submissionId}")
    public ContentVideoSubmissionView withdraw(Authentication authentication, @PathVariable UUID submissionId) {
        return service.withdraw(ContentSubjects.actor(authentication), submissionId);
    }

    /** 上传结果：地址（提交投稿时原样带上）、类型 IMAGE / VIDEO、字节数。 */
    record ContentUploadView(String url, String kind, long sizeBytes) {
    }

    record SubmissionRequest(String cityCode, String title, String caption, String videoUrl, String coverUrl,
                             Integer durationSeconds, String orientation) {
    }
}
