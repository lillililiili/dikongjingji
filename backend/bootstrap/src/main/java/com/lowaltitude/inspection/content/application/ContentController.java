package com.lowaltitude.inspection.content.application;

import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 发现页的图文内容（H1，契约 contracts/openapi-content.yaml 2.0.0）。公开只读，不需要登录。
 * 必填的 cityCode 声明为 required = false，缺失时由读服务按参数无效处理并返回 400。
 */
@RestController
public final class ContentController {

    private final ContentReadService service;

    public ContentController(ContentReadService service) {
        this.service = service;
    }

    /** 浏览与搜索共用频道的可见范围和分页。 */
    @GetMapping("/api/v1/content/feed")
    public ContentFeedView feed(
            @RequestParam(required = false) String cityCode,
            @RequestParam(required = false) String channel,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) UUID leadArticleId,
            @RequestParam(required = false) String newsCategory,
            @RequestParam(required = false) String spotlight,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        if (newsCategory != null || spotlight != null) {
            if (!"KNOWLEDGE".equals(channel) || keyword != null || leadArticleId != null) {
                throw new IllegalArgumentException("news filters require the knowledge channel");
            }
            return service.news(cityCode, newsCategory, spotlight, page, size);
        }
        return service.feed(cityCode, channel, keyword, page, size, leadArticleId);
    }

    @GetMapping("/api/v1/content/videos/{videoId}/author-videos")
    public ContentFeedView authorVideos(
            @PathVariable UUID videoId,
            @RequestParam(required = false) String cityCode,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return service.authorVideos(videoId, cityCode, page, size);
    }

    @GetMapping("/api/v1/content/articles/{articleId}")
    public ContentArticleView article(@PathVariable UUID articleId, @RequestParam(required = false) String cityCode) {
        return service.article(articleId, cityCode);
    }

    /** R6-3 相关内容：提到某个对象（商品详情传 PRODUCT 和商品 ID）的图文卡片。 */
    @GetMapping("/api/v1/content/related")
    public ContentRelatedView related(
            @RequestParam(required = false) String refType,
            @RequestParam(required = false) UUID refId,
            @RequestParam(required = false) String cityCode,
            @RequestParam(required = false) Integer limit,
            @RequestParam(defaultValue = "false") boolean includeVideos
    ) {
        return includeVideos ? service.related(refType, refId, cityCode, limit, true)
                : service.related(refType, refId, cityCode, limit);
    }
}
