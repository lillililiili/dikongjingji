package com.lowaltitude.inspection.content.application;

import com.lowaltitude.inspection.search.application.SearchPorts;
import org.springframework.stereotype.Component;

/**
 * 全局搜索的内容组沿用统一扫描规则，在推荐图文和视频中匹配标题或发布方名称，不含专题。
 * 发现页内搜索直接使用内容列表的关键词过滤和分页。
 */
@Component
public class ContentSearchFeed implements SearchPorts.Contents {

    private final ContentReadService service;

    public ContentSearchFeed(ContentReadService service) {
        this.service = service;
    }

    @Override
    public SearchPorts.Found search(String cityCode, String keyword, int limit) {
        return SearchPorts.scan(
                (page, size) -> {
                    ContentFeedView loaded = service.feed(cityCode, null, page, size);
                    return new SearchPorts.Page<>(loaded.items(), loaded.hasMore());
                },
                card -> SearchPorts.contains(keyword, card.title(), card.author() == null ? null : card.author().name()),
                limit);
    }
}
