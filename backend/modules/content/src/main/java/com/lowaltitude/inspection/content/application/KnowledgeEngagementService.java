package com.lowaltitude.inspection.content.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.UUID;

import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeMapper.Engagement;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;

public class KnowledgeEngagementService {
    enum Action { READ, LIKE, UNLIKE }

    private final KnowledgeMapper mapper;
    private final Clock clock;

    KnowledgeEngagementService(KnowledgeMapper mapper, Clock clock) {
        this.mapper = mapper;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public ContentKnowledgeEngagementView get(UUID articleId, String cityCode, ContentActor viewer) {
        return current(articleId, ContentReadService.requireCity(cityCode), viewer, OffsetDateTime.now(clock));
    }

    @Transactional
    public ContentKnowledgeEngagementView update(UUID articleId, String cityCode, ContentActor actor, Action action) {
        if (actor == null || actor.accountId() == null) throw new ContentException(ContentException.Error.UNAUTHORIZED);
        String city = ContentReadService.requireCity(cityCode);
        OffsetDateTime now = OffsetDateTime.now(clock);
        if (mapper.lockVisible(articleId, city, now) == null) throw new ContentNotFoundException();
        switch (action) {
            case READ -> mapper.read(articleId, actor.accountId(), now);
            case LIKE -> mapper.like(articleId, actor.accountId(), now);
            case UNLIKE -> mapper.unlike(articleId, actor.accountId());
        }
        return current(articleId, city, actor, now);
    }

    private ContentKnowledgeEngagementView current(UUID id, String city, ContentActor viewer, OffsetDateTime now) {
        Engagement result = mapper.engagement(id, city, viewer == null ? null : viewer.accountId(), now,
                now.minusDays(KnowledgeRecommendation.WINDOW_DAYS));
        if (result == null) throw new ContentNotFoundException();
        return new ContentKnowledgeEngagementView(id, result.readerCount(), result.likeCount(), result.liked());
    }

    // 按最近一次有效阅读去重，窗口之外不参与统计，次日清理过期关联。
    @Scheduled(cron = "0 20 3 * * *", zone = "Asia/Shanghai")
    @Transactional
    public void expireReads() {
        mapper.expireReads(OffsetDateTime.now(clock).minusDays(KnowledgeRecommendation.WINDOW_DAYS));
    }
}
