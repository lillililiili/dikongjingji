package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

import com.lowaltitude.inspection.content.application.KnowledgeEngagementService.Action;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeMapper.Engagement;
import org.junit.jupiter.api.Test;

class KnowledgeEngagementServiceTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-17T03:20:00Z");
    private static final UUID ID = UUID.randomUUID();
    private static final ContentActor VIEWER = ContentActor.customer(UUID.randomUUID());
    private final KnowledgeMapper mapper = mock(KnowledgeMapper.class);
    private final KnowledgeEngagementService service = new KnowledgeEngagementService(mapper,
            Clock.fixed(NOW.toInstant(), ZoneOffset.UTC));

    @Test
    void guestGetsOnlyAggregatesAndViewingDoesNotCreateARead() {
        when(mapper.engagement(ID, "370100", null, NOW, NOW.minusDays(7)))
                .thenReturn(new Engagement(ID, 3, 2, false));
        assertThat(service.get(ID, "370100", null)).isEqualTo(new ContentKnowledgeEngagementView(ID, 3, 2, false));
        verify(mapper).engagement(ID, "370100", null, NOW, NOW.minusDays(7));
        verifyNoMoreInteractions(mapper);
    }

    @Test
    void missingIdentityAndInvalidCityAreRejectedBeforeWriting() {
        assertThatThrownBy(() -> service.update(ID, "370100", null, Action.READ))
                .isInstanceOf(ContentException.class);
        assertThatThrownBy(() -> service.update(ID, "", VIEWER, Action.LIKE))
                .isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(mapper);
    }

    @Test
    void removedArticleCannotBeReadOrLiked() {
        for (Action action : Action.values()) {
            assertThatThrownBy(() -> service.update(ID, "370100", VIEWER, action))
                    .isInstanceOf(ContentNotFoundException.class);
        }
        verify(mapper, org.mockito.Mockito.times(3)).lockVisible(ID, "370100", NOW);
        verifyNoMoreInteractions(mapper);
    }

    @Test
    void expiredReadsArePurgedAtTheSameCutoffUsedForDisplay() {
        service.expireReads();
        verify(mapper).expireReads(NOW.minusDays(7));
        verifyNoMoreInteractions(mapper);
    }
}
