-- 加速已发布视频与封面按媒体地址校验公开可见性，降低视频 Range 分片与回滑校验开销。
CREATE INDEX idx_content_article_published_video_url ON content_article (video_url)
    WHERE kind = 'VIDEO' AND status = 'PUBLISHED' AND video_url IS NOT NULL;

CREATE INDEX idx_content_article_published_cover_url ON content_article (cover_url)
    WHERE status = 'PUBLISHED' AND cover_url IS NOT NULL;
