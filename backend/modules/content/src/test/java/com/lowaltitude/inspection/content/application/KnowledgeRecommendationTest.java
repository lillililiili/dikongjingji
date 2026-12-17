package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeMapper.Candidate;
import org.junit.jupiter.api.Test;

class KnowledgeRecommendationTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-17T08:00:00+08:00");
    private static final String COVER = "https://example.org/cover.jpg";
    private static final UUID FIRST = UUID.fromString("10000000-0000-4000-8000-000000000001");
    private static final UUID SECOND = UUID.fromString("f1000000-0000-4000-8000-000000000002");

    @Test
    void completeArticleCanWinBeforeTheFirstReaderArrives() {
        Candidate brief = new Candidate(FIRST, COVER, NOW, 0, 0, 79, false, false);
        Candidate guide = new Candidate(SECOND, COVER, NOW.minusDays(8), 0, 0, 240, true, true);
        assertThat(KnowledgeRecommendation.pick(List.of(brief, guide), NOW)).isEqualTo(SECOND);
        Candidate plain = new Candidate(SECOND, COVER, NOW.minusDays(8), 0, 0, 240, false, false);
        assertThat(KnowledgeRecommendation.pick(List.of(plain, brief), NOW)).isEqualTo(FIRST);
    }

    @Test
    void readersAndLikesIndependentlyMoveAnOlderArticleWithDiminishingReturns() {
        Candidate recent = new Candidate(FIRST, COVER, NOW, 0, 0, 100, true, true);
        Candidate read = new Candidate(SECOND, COVER, NOW.minusDays(10), 2, 0, 100, true, true);
        Candidate liked = new Candidate(SECOND, COVER, NOW.minusDays(10), 0, 1, 100, true, true);
        assertThat(KnowledgeRecommendation.pick(List.of(recent, read), NOW)).isEqualTo(SECOND);
        assertThat(KnowledgeRecommendation.pick(List.of(recent, liked), NOW)).isEqualTo(SECOND);
        Candidate sevenReads = new Candidate(FIRST, COVER, NOW, 7, 0, 0, false, false);
        Candidate threeLikes = new Candidate(SECOND, COVER, NOW.minusHours(1), 0, 3, 0, false, false);
        assertThat(KnowledgeRecommendation.pick(List.of(sevenReads, threeLikes), NOW)).isEqualTo(SECOND);
    }

    @Test
    void freshnessChangesAfterThreeAndSevenDays() {
        Candidate fresh = new Candidate(FIRST, COVER, NOW.minusDays(3), 0, 0, 79, true, false);
        Candidate week = new Candidate(SECOND, COVER, NOW.minusDays(7), 0, 0, 80, true, false);
        assertThat(KnowledgeRecommendation.pick(List.of(week, fresh), NOW)).isEqualTo(FIRST);
        Candidate old = new Candidate(FIRST, COVER, NOW.minusDays(7).minusSeconds(1), 0, 0, 80, true, false);
        assertThat(KnowledgeRecommendation.pick(List.of(week, old), NOW)).isEqualTo(SECOND);
    }

    @Test
    void tiesUseStableDatabaseOrderAndInvalidCoversNeverLead() {
        Candidate a = new Candidate(FIRST, COVER, NOW, 0, 0, 0, false, false);
        Candidate b = new Candidate(SECOND, COVER, NOW, 0, 0, 0, false, false);
        assertThat(KnowledgeRecommendation.pick(List.of(a, b), NOW)).isEqualTo(SECOND);
        assertThat(KnowledgeRecommendation.pick(List.of(b, a), NOW)).isEqualTo(SECOND);
        Candidate broken = new Candidate(SECOND, "http://invalid", NOW, 900, 90, 300, true, true);
        assertThat(KnowledgeRecommendation.pick(List.of(broken, a), NOW)).isEqualTo(FIRST);
        assertThat(KnowledgeRecommendation.pick(List.of(broken), NOW)).isNull();
        assertThat(KnowledgeRecommendation.pick(List.of(), NOW)).isNull();
    }
}
