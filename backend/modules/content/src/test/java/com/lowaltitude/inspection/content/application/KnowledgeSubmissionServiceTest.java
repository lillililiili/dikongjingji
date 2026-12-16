package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.content.application.KnowledgeSubmissionService.Draft;
import com.lowaltitude.inspection.content.application.ops.ContentOpsPorts;
import com.lowaltitude.inspection.content.infrastructure.ContentWordListFilter;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentOpsMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeSubmissionMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeSubmissionMapper.Row;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class KnowledgeSubmissionServiceTest {
    private static final String IMAGE = "https://media.example.com/ops-media/0b7c1c2e-1111-4a3b-9c1d-000000000002.jpg";
    private final UUID account = UUID.randomUUID(), key = UUID.randomUUID(), id = UUID.randomUUID();
    private final ContentActor actor = ContentActor.customer(account);
    private final KnowledgeSubmissionMapper mapper = mock(KnowledgeSubmissionMapper.class);
    private final ContentOpsMapper blocks = mock(ContentOpsMapper.class);
    private final ContentOpsPorts.Cities cities = mock(ContentOpsPorts.Cities.class);
    private final KnowledgeSubmissionService service = new KnowledgeSubmissionService(mapper,
            mock(ContentVideoSubmissionMapper.class), blocks, cities, (url, video) -> !video && IMAGE.equals(url),
            mock(ContentPorts.Profiles.class), new ContentWordListFilter());

    @BeforeEach
    void setup() {
        when(cities.cityName("370500")).thenReturn(Optional.of("东营市"));
    }

    private Row row(String status, String body, UUID article) {
        return new Row(id, account, "370500", "观察", IMAGE, body, IMAGE, status, null, article, OffsetDateTime.now(), null);
    }

    @Test
    void onlyIdenticalDraftsCanReuseTheKeyAndPendingIsPrivate() {
        Draft draft = new Draft("370500", " 观察 ", IMAGE, "经验", List.of(IMAGE));
        var first = service.submit(actor, key, draft);
        assertThat(first.created()).isTrue();
        assertThat(first.submission().status()).isEqualTo(ContentVideoSubmissionStatus.PENDING);
        assertThat(first.submission().articleId()).isNull();
        verify(mapper).insert(any(), eq(key));
        when(mapper.findByKey(account, key)).thenReturn(row("PENDING", "经验", null));
        assertThat(service.submit(actor, key, draft).created()).isFalse();
        assertThatThrownBy(() -> service.submit(actor, key, new Draft("370500", "观察", IMAGE, "修改", List.of(IMAGE))))
                .isInstanceOf(ContentException.class);
        verifyNoInteractions(blocks);
    }

    @Test
    void refusesInvalidImagesBlockedContentAndQueueOverflow() {
        assertThatThrownBy(() -> service.submit(actor, key, new Draft("370500", "标题", IMAGE, "正文",
                List.of("https://other.example.com/x.jpg")))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.submit(actor, key, new Draft("370500", "标题", IMAGE, "加微信领红包", List.of())))
                .isInstanceOf(ContentException.class);
        when(mapper.count(account, "PENDING")).thenReturn(5L);
        assertThatThrownBy(() -> service.submit(actor, key, new Draft("370500", "标题", IMAGE, "正文", List.of())))
                .isInstanceOf(ContentException.class);
    }

    @Test
    void anotherUserCannotDeleteAndStaleReviewsCannotPublishTwice() {
        when(mapper.lock(id)).thenReturn(row("APPROVED", "内容", UUID.randomUUID()));
        assertThatThrownBy(() -> service.withdraw(ContentActor.customer(UUID.randomUUID()), id))
                .isInstanceOf(ContentNotFoundException.class);
        assertThatThrownBy(() -> service.approve(id, UUID.randomUUID())).isInstanceOf(OpsException.class);
        assertThatThrownBy(() -> service.reject(id, "   ", UUID.randomUUID())).isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(blocks);
    }

    @Test
    void withdrawHidesTheExistingPublicArticle() {
        UUID article = UUID.randomUUID();
        when(mapper.lock(id)).thenReturn(row("APPROVED", "内容", article));
        service.withdraw(actor, id);
        verify(mapper).offline(eq(article), any());
        verify(mapper).withdraw(eq(id), any());
    }
}
