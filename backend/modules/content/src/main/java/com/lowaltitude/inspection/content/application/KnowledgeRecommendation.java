package com.lowaltitude.inspection.content.application;

import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeMapper.Candidate;

/** 对近期活跃文章及最新一批知识选出唯一大图。质量分只衡量正文完整度，不做语义判断。 */
final class KnowledgeRecommendation {
    static final int WINDOW_DAYS = 7;
    static final int RECENT_LIMIT = 100;

    private KnowledgeRecommendation() {}

    static UUID pick(List<Candidate> candidates, OffsetDateTime now) {
        return candidates.stream()
                .filter(c -> ContentReadService.secureUrl(c.coverUrl()) != null)
                .max(Comparator.comparingDouble((Candidate c) -> score(c, now))
                        .thenComparing(Candidate::publishedAt)
                        .thenComparing(c -> c.id().toString()))
                .map(Candidate::id).orElse(null);
    }

    private static double score(Candidate c, OffsetDateTime now) {
        // 前几次互动的影响较大，人数翻倍才再增加一档，避免历史热门长期占位。
        double reads = 2 * Math.log1p(c.readers()) / Math.log(2);
        double likes = 4 * Math.log1p(c.likes()) / Math.log(2);
        int completeness = (c.characters() >= 240 ? 2 : c.characters() >= 80 ? 1 : 0)
                + (c.structured() ? 1 : 0) + (c.illustrated() ? 1 : 0);
        int freshness = !c.publishedAt().isBefore(now.minusDays(3)) ? 2
                : !c.publishedAt().isBefore(now.minusDays(WINDOW_DAYS)) ? 1 : 0;
        return reads + likes + completeness + freshness;
    }
}
