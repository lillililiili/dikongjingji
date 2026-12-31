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

    private static Draft original(String city, String title, String cover, String body, List<String> images) {
        return new Draft(city, title, cover, body, images, "TECHNOLOGY", "ORIGINAL", null, null, null, false, true, 0, null);
    }

    private Row row(String status, String body, UUID article) {
        return new Row(id, account, "370500", "观察", IMAGE, body, IMAGE, status, null, article, OffsetDateTime.now(), null,
                0, "TECHNOLOGY", "ORIGINAL", null, null, null, false, null);
    }

    @Test
    void removalRequiresAnExplanationAndLeavesTheExistingArticleUnpublished() {
        UUID article = UUID.randomUUID();
        for (String reason : List.of("  ", "文".repeat(201))) {
            assertThatThrownBy(() -> service.remove(id, reason, account)).isInstanceOf(IllegalArgumentException.class);
        }
        verifyNoInteractions(mapper);
        when(mapper.lock(id)).thenReturn(row("APPROVED", "原稿", article), row("REMOVED", "原稿", article));
        assertThat(service.remove(id, " 需补充授权说明 ", account).status()).isEqualTo(ContentVideoSubmissionStatus.REMOVED);
        verify(mapper).offline(eq(article), any());
        verify(mapper).remove(eq(id), eq("需补充授权说明"), eq(account), any());
    }

    @Test
    void reviewFiltersRejectUnknownCodesAndLimitSearchText() {
        for (String[] values : List.of(new String[]{"x".repeat(121), null, null},
                new String[]{null, "VIDEO", null}, new String[]{null, null, "ANONYMOUS"})) {
            assertThatThrownBy(() -> service.reviewList(null, null, values[0], values[1], values[2], 1, 20))
                    .isInstanceOf(IllegalArgumentException.class);
        }
        verifyNoInteractions(mapper);
    }

    @Test
    void onlyIdenticalDraftsCanReuseTheKeyAndPendingIsPrivate() {
        Draft draft = original("370500", " 观察 ", IMAGE, "经验", List.of(IMAGE));
        var first = service.submit(actor, key, draft);
        assertThat(first.created()).isTrue();
        assertThat(first.submission().status()).isEqualTo(ContentVideoSubmissionStatus.PENDING);
        assertThat(first.submission().articleId()).isNull();
        verify(mapper).insert(any(), eq(key));
        when(mapper.findByKey(account, key)).thenReturn(row("PENDING", "经验", null));
        assertThat(service.submit(actor, key, draft).created()).isFalse();
        assertThatThrownBy(() -> service.submit(actor, key, original("370500", "观察", IMAGE, "修改", List.of(IMAGE))))
                .isInstanceOf(ContentException.class);
        verifyNoInteractions(blocks);
    }

    @Test
    void refusesInvalidImagesBlockedContentAndQueueOverflow() {
        assertThatThrownBy(() -> service.submit(actor, key, original("370500", "标题", IMAGE, "正文",
                List.of("https://other.example.com/x.jpg")))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.submit(actor, key, original("370500", "标题", IMAGE, "加微信领红包", List.of())))
                .isInstanceOf(ContentException.class);
        when(mapper.count(account, "PENDING")).thenReturn(5L);
        assertThatThrownBy(() -> service.submit(actor, key, original("370500", "标题", IMAGE, "正文", List.of())))
                .isInstanceOf(ContentException.class);
    }

    @Test
    void anotherUserCannotDeleteAndStaleReviewsCannotPublishTwice() {
        when(mapper.lock(id)).thenReturn(row("APPROVED", "内容", UUID.randomUUID()));
        assertThatThrownBy(() -> service.withdraw(ContentActor.customer(UUID.randomUUID()), id))
                .isInstanceOf(ContentNotFoundException.class);
        assertThatThrownBy(() -> service.approve(id, UUID.randomUUID(), true)).isInstanceOf(OpsException.class);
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

    @Test
    void onlyOwnerProofAndExplicitDeclarationCanEnterTheManualQueue() {
        UUID proof = UUID.randomUUID();
        Draft input = new Draft("ALL", "观察", IMAGE, "飞行数据", List.of(), "TECHNOLOGY", "LICENSED",
                "技术编辑", "https://example.org/flight", proof, true, true, 0, null);
        assertThatThrownBy(() -> service.submit(actor, key, input)).isInstanceOf(IllegalArgumentException.class);
        when(mapper.ownedProof(proof, account)).thenReturn(proof);
        var pending = service.submit(actor, key, input).submission();
        assertThat(pending.hasProof()).isTrue();
        assertThat(pending.cityCode()).isEqualTo("ALL");
        assertThat(pending.articleId()).isNull();
        verifyNoInteractions(blocks);
        assertThatThrownBy(() -> service.submit(actor, key, new Draft("370500", "观察", IMAGE, "正文", List.of(),
                "INDUSTRY", "LICENSED", "作者", "https://example.org/?token=private", proof, false, true, 0, null)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.submit(actor, key, new Draft("ALL", "观察", IMAGE, "正文", List.of(),
                "INDUSTRY", "ORIGINAL", null, null, null, null, true, 0, null)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.submit(actor, key, new Draft("ALL", "观察", IMAGE, "正文", List.of(),
                "INDUSTRY", "ORIGINAL", null, null, null, false, false, 0, null)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void reviewRequiresConfirmationAndPublishesAttributionWithoutProof() {
        UUID proof = UUID.randomUUID();
        UUID reviewer = UUID.randomUUID();
        Row input = new Row(id, account, "ALL", "观察", IMAGE, "说明", "", "PENDING", null, null,
                OffsetDateTime.now(), null, 0, "REVIEW", "LICENSED", "技术编辑", "https://example.org/source",
                proof, true, null);
        when(mapper.lock(id)).thenReturn(input);
        assertThatThrownBy(() -> service.approve(id, reviewer, false)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.approve(id, reviewer, true)).isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(blocks);
        when(mapper.ownedProof(proof, account)).thenReturn(proof);
        service.approve(id, reviewer, true);
        verify(mapper).publish(eq(input), any(), any(), any(), eq("授权转载 · 技术编辑 · 含 AI 生成内容"));
        verify(blocks).insertBlock(any(), any(), eq(1), eq("NOTICE"), eq("原作者 技术编辑\n原文 https://example.org/source"),
                any(), any(), any());
    }

    @Test
    void draftsArePrivateAndCannotOverwriteStaleVersions() {
        var unfinished = new Draft("ALL", "草稿", null, null, List.of(), null, "ORIGINAL",
                null, null, null, null, false, 0, null);
        when(mapper.saveDraft(any())).thenReturn(1);
        var saved = service.saveDraft(actor, key, unfinished);
        assertThat(saved.draft().rightsConfirmed()).isFalse();
        assertThat(saved.revision()).isEqualTo(1);
        when(mapper.draft(account, key)).thenReturn(new Row(key, account, "ALL", "草稿", null, null, "", "DRAFT",
                null, null, OffsetDateTime.now(), null, 1, null, "ORIGINAL", null, null, null, null, null));
        assertThatThrownBy(() -> service.saveDraft(actor, key, unfinished)).isInstanceOf(OpsException.class);
        assertThatThrownBy(() -> service.submit(actor, key, original("ALL","稿件",IMAGE,"正文",List.of())))
                .isInstanceOf(OpsException.class);
        assertThatThrownBy(() -> service.discard(ContentActor.customer(UUID.randomUUID()), key, 1))
                .isInstanceOf(OpsException.class);
        assertThatThrownBy(() -> service.rejected(ContentActor.customer(UUID.randomUUID()), id))
                .isInstanceOf(ContentNotFoundException.class);
        verifyNoInteractions(blocks);
    }

    @Test
    void proofQuotaAndMissingFilesFailClosed() {
        when(mapper.uploadsSince(eq(account), any())).thenReturn(12);
        assertThatThrownBy(() -> service.uploadProof(actor, new byte[]{1})).isInstanceOf(OpsException.class);
        assertThatThrownBy(() -> service.uploadProof(actor, new byte[2 * 1024 * 1024 + 1]))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.reviewProof(id)).isInstanceOf(ContentNotFoundException.class);
        byte[] jpeg = new byte[]{-1, -40, -1};
        when(mapper.reviewProof(id)).thenReturn(new KnowledgeSubmissionMapper.ProofRow(jpeg));
        assertThat(service.reviewProof(id)).containsExactly(jpeg);
        service.expireUnboundProofs();
        verify(mapper).clearUnboundProofs(any());
    }
}
