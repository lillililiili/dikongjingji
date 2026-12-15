package com.lowaltitude.inspection.ops.media;

import java.io.IOException;

import com.lowaltitude.inspection.ops.OpsActors;
import com.lowaltitude.inspection.ops.ProviderActor;
import com.lowaltitude.inspection.ops.media.OpsMediaService.OpsMediaContent;
import com.lowaltitude.inspection.ops.media.OpsMediaService.OpsMediaView;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * 机构工作台素材与课程视频上传及预览（契约 contracts/openapi-provider-supply.yaml 1.0.0）：
 * 供入驻商家/服务商上传场馆封面、设备图、课程章节 MP4 视频、服务与活动图片并在工作台内预览。
 */
@RestController
public final class ProviderMediaController {

    private static final String MEDIA = "/api/v1/provider/media";

    private final OpsMediaService service;
    private final OpsActors actors;

    public ProviderMediaController(OpsMediaService service, OpsActors actors) {
        this.service = service;
        this.actors = actors;
    }

    @PostMapping(path = MEDIA, consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<OpsMediaView> upload(Authentication authentication,
                                               @RequestPart("file") MultipartFile file) throws IOException {
        ProviderActor actor = actors.provider(authentication);
        if (file.isEmpty() || file.getSize() > OpsMediaService.MAX_VIDEO_BYTES) {
            throw new IllegalArgumentException("file size is invalid");
        }
        return ResponseEntity.status(201).body(service.upload(file.getBytes(), actor.asOpsActor()));
    }

    @GetMapping(MEDIA + "/{fileName}")
    public ResponseEntity<Resource> content(Authentication authentication, @PathVariable String fileName) {
        actors.provider(authentication);
        OpsMediaContent content = service.open(fileName);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(content.contentType()))
                .cacheControl(CacheControl.noStore().cachePrivate())
                .header("X-Content-Type-Options", "nosniff")
                .body(content.content());
    }
}
