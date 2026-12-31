package com.lowaltitude.inspection.content.application;

import java.io.IOException;
import java.util.UUID;

import com.lowaltitude.inspection.ops.OpsActors;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import com.lowaltitude.inspection.ops.media.VideoPreparations;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

@RestController
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public final class CircleMediaController {
    private final CircleSession identities;
    private final CircleMedia media;
    private final VideoPreparations videos;
    private final OpsActors operators;

    public CircleMediaController(CircleSession identities, CircleMedia media, VideoPreparations videos, OpsActors operators) {
        this.identities = identities;
        this.media = media;
        this.videos = videos;
        this.operators = operators;
    }

    record Uploaded(String url) {}

    @PostMapping(path = "/api/v1/circle/media", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<Uploaded> upload(Authentication auth,
            @RequestHeader(value = "X-Circle-Identity", required = false) String identity,
            @RequestParam("file") MultipartFile file, @RequestParam(defaultValue = "false") boolean video,
            @RequestParam(defaultValue = "false") boolean privateMessage) throws IOException {
        var actor = identities.require(auth, identity);
        if (privateMessage) {
            media.requireChat();
            if (video) throw new IllegalArgumentException("private messages require images");
        }
        long limit = video ? OpsMediaService.MAX_VIDEO_BYTES : OpsMediaService.MAX_IMAGE_BYTES;
        if (file == null || file.isEmpty() || file.getSize() > limit) throw new IllegalArgumentException("invalid media size");
        media.checkQuota(actor, file.getSize());
        byte[] bytes = video ? transcode(actor.accountId(), file) : KnowledgeProofImage.encode(file);
        if (bytes.length == 0 || bytes.length > limit) throw new IllegalArgumentException("invalid encoded media size");
        // 关联状态、身份或会话可能在转码期间发生变化。不得将素材转存到其他账号或身份。
        var current = identities.require(auth, identity);
        if (!actor.accountId().equals(current.accountId()) || actor.pilot() != current.pilot()) {
            throw new ContentException(ContentException.Error.FORBIDDEN);
        }
        String url = media.store(current, bytes, video, privateMessage);
        return ResponseEntity.status(201).cacheControl(CacheControl.noStore()).body(new Uploaded(url));
    }

    /** 视频投稿的临时预览区只产出标准 MP4。圈内不执行发布到公开桶的 save。 */
    private byte[] transcode(UUID account, MultipartFile file) throws IOException {
        UUID job = videos.start(account, file);
        try {
            videos.await(account, job);
            Resource preview = videos.asset(account, job, "preview.mp4").content();
            if (preview.contentLength() > OpsMediaService.MAX_VIDEO_BYTES) {
                throw new IllegalArgumentException("invalid encoded video size");
            }
            return preview.getContentAsByteArray();
        } finally {
            videos.cancel(account, job);
        }
    }

    @GetMapping(CircleMedia.PATH + "{id}")
    ResponseEntity<StreamingResponseBody> get(Authentication auth,
            @RequestHeader(value = "X-Circle-Identity", required = false) String identity, @PathVariable UUID id,
            @RequestHeader(value = HttpHeaders.RANGE, required = false) String range) {
        return response(media.read(identities.viewer(auth, identity), id, range), range != null);
    }

    @GetMapping("/api/v1/ops/circle/media/{id}")
    ResponseEntity<StreamingResponseBody> review(Authentication auth, @PathVariable UUID id,
            @RequestHeader(value = HttpHeaders.RANGE, required = false) String range) {
        operators.operator(auth);
        return response(media.review(id, range), range != null);
    }

    private ResponseEntity<StreamingResponseBody> response(CircleMedia.Asset asset, boolean partial) {
        boolean invalid = asset.data() == null;
        var reply = ResponseEntity.status(invalid ? 416 : partial ? 206 : 200)
                .cacheControl(CacheControl.noStore()).header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.ACCEPT_RANGES, "bytes");
        if (invalid) return reply.header(HttpHeaders.CONTENT_RANGE, "bytes */" + asset.total()).build();
        if (partial) reply.header(HttpHeaders.CONTENT_RANGE,
                "bytes " + asset.first() + "-" + asset.last() + "/" + asset.total());
        return reply.contentLength(asset.last() - asset.first() + 1L)
                .contentType(MediaType.parseMediaType(asset.type())).body(asset::writeTo);
    }
}
