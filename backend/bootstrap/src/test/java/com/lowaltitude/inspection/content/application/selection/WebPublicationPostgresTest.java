package com.lowaltitude.inspection.content.application.selection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.lowaltitude.inspection.content.application.NewsIntelligence;
import com.lowaltitude.inspection.content.application.NewsIntelligence.*;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic;
import com.lowaltitude.inspection.content.application.ops.ContentOpsError;
import com.lowaltitude.inspection.content.application.ops.ContentOpsService;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.*;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentNewsMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentOpsMapper;
import com.lowaltitude.inspection.identity.domain.IdentityAccount;
import com.lowaltitude.inspection.identity.domain.IdentityAccountPort;
import com.lowaltitude.inspection.identity.domain.IdentityAccountStatus;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL",
        matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class WebPublicationPostgresTest {
    final SelectionPostgresTest f = new SelectionPostgresTest();
    final WebCovers covers = mock(WebCovers.class);
    final IdentityAccountPort accounts = mock(IdentityAccountPort.class);
    final Research study = new Research("无人机云台更新与兼容范围", "TECHNOLOGY", f.now.minusDays(1).withNano(0), f.facts,
            new Hit("厂商产品说明","https://www.example.org/guide"),
            new Hit("技术参考手册","https://example.com/spec"),"web-search",false);
    ContentMapper reads;
    ContentNewsMapper news;
    ContentOpsService ops;
    SelectionWorker job;
    final String originalImage = "https://assets.example.org/ops-media/" + UUID.randomUUID() + ".png";

    private void run(boolean publish, Runnable assertions) {
        var dataSource = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var tx = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
        tx.executeWithoutResult(status -> {
            status.setRollbackOnly();
            var jdbc = new JdbcTemplate(dataSource);
            SelectionPublicationPostgresTest.isolate(jdbc);
            f.db = JdbcClient.create(jdbc);
            f.actor = UUID.randomUUID();
            jdbc.update("INSERT INTO identity_user(id, login_name, display_name, password_hash) VALUES(?,?,?,?)",
                    f.actor, f.actor.toString(), "运营", "!");
            when(accounts.findBySubjectId(f.actor)).thenReturn(Optional.of(new IdentityAccount(
                    f.actor,"operator","!", IdentityAccountStatus.ACTIVE,Set.of("PLATFORM_OPERATOR"),null,Set.of(),0)));
            when(covers.ready()).thenReturn(true);
            when(covers.select(any(),eq(f.actor))).thenReturn(f.cover);
            when(covers.permits(any(),eq(f.cover))).thenReturn(true);
            when(f.media.isUploadedUrl(f.cover,false)).thenReturn(true);
            when(f.cloud.ready()).thenReturn(true);
            when(f.cloud.research(anyString())).thenReturn(Optional.of(study));
            when(f.cloud.compose(f.facts)).thenReturn(f.draft);
            when(f.cloud.reviewFinal(any())).thenReturn(new Check(true, "final-check"));
            when(f.media.isUploadedUrl(originalImage,false)).thenReturn(true);
            var session = SelectionPublicationPostgresTest.mappers(dataSource);
            reads = session.getMapper(ContentMapper.class);
            news = session.getMapper(ContentNewsMapper.class);
            ops = new ContentOpsService(session.getMapper(ContentOpsMapper.class),reads,news, org -> Optional.empty(), city -> Optional.empty(), (type,id) -> false);
            var web = new WebSelection(accounts, covers, true, f.actor.toString());
            f.desk = new SelectionDesk(f.db,f.media,f.clock,Optional.of(f.cloud),f.actor.toString(),publish,5,web);
            var proxy = new org.springframework.aop.framework.ProxyFactory(f.desk);
            proxy.setProxyTargetClass(true);
            f.desk = (SelectionDesk) proxy.getProxy();
            job = new SelectionWorker(f.desk,ops,tx);
            assertions.run();
            verify(f.cloud,never()).verify(any(),any());
            verify(f.cloud,never()).verifyWebBrief(any(),any());
            verify(f.cloud,never()).verifyResearch(any(),any());
            verify(f.cloud,never()).verifyReprint(any(),any(),any());
            verify(f.cloud,never()).moderateText(any(),any());
            verify(f.cloud,never()).moderateImage(any());
            verify(f.cloud,never()).moderate(any(),any());
        });
    }

    private FinalReview reviewOf(Draft draft, String cover) {
        var capture = org.mockito.ArgumentCaptor.forClass(FinalReview.class);
        verify(f.cloud,times(1)).reviewFinal(capture.capture());
        var review = capture.getValue();
        assertThat(review.draft()).isEqualTo(draft);
        assertThat(review.coverUrl()).isEqualTo(cover);
        assertThat(review.category()).isEqualTo("TECHNOLOGY");
        return review;
    }

    private SelectionDesk.Material material(UUID source,String title,String body,boolean withImage) {
        return new SelectionDesk.Material(source,Topic.DRONE,title,f.url,f.now.minusDays(1),body,
                withImage ? originalImage : null,"TECHNOLOGY",true,true,withImage,"署名作者",withImage?"供图机构":null);
    }

    @Test void permittedOriginalBeatsWebDraftAndKeepsEveryParagraphAndImageCredit() {
        run(true, () -> {
            f.desk.queue(f.actor);
            assertThat(job.searchOne()).isTrue();
            verify(covers).select(any(),eq(f.actor));
            clearInvocations(covers);
            String body = "云台镜头调试说明。".repeat(185);
            f.desk.submit(f.actor,material(f.source(),study.title(),body,true));
            assertThat(job.processOne()).isTrue();
            var row = f.desk.list(f.actor,null,SelectionDesk.Status.PUBLISHED,1,10).items().getFirst();
            assertThat(row.publishingKind()).isEqualTo("REPRINT");
            assertThat(row.coverKind()).isEqualTo("ORIGINAL");
            assertThat(row.summary()).isNull();
            var article = reads.findArticle(row.articleId(),"370100",f.desk.now());
            assertThat(article.title()).isEqualTo(study.title());
            assertThat(article.coverUrl()).isEqualTo(originalImage);
            var content = reads.findBlocks(row.articleId()).stream().map(ContentMapper.BlockRow::text)
                    .collect(java.util.stream.Collectors.joining());
            assertThat(content).contains(body,"署名作者","供图机构",f.url).doesNotContain("AI 生成");
            var review = reviewOf(new Draft(study.title(),body),originalImage);
            assertThat(review.evidence()).isEqualTo(body);
            assertThat(review.reprintAuthorized()).isTrue();
            assertThat(review.originalAuthor()).isEqualTo("署名作者");
            assertThat(review.imageCredit()).isEqualTo("供图机构");
            assertThat(review.primary()).isEqualTo(new Hit(study.title(),f.url));
            assertThat(review.secondary()).isNull();
            verify(f.cloud,never()).compose(anyString());
            job.processOne();
            verify(covers,never()).select(any(),any());
            assertThat(f.desk.list(f.actor,null,SelectionDesk.Status.PUBLISHED,1,10).total()).isEqualTo(1);
        });
    }

    @Test void textOnlyPermissionUsesThemeInTheSameFinalReviewAndKeepsOriginal() {
        run(true, () -> {
            String title="无人机新品功能说明";
            String body="本次升级新增云台镜头调节选项。";
            f.desk.submit(f.actor,material(f.source(),title,body,false));
            assertThat(job.processOne()).isTrue();
            assertThat(job.processOne()).isFalse();
            var row = f.desk.list(f.actor,null,SelectionDesk.Status.PUBLISHED,1,10).items().getFirst();
            assertThat(row.publishingKind()).isEqualTo("REPRINT");
            assertThat(row.coverKind()).isEqualTo("THEME");
            var order=inOrder(f.cloud,covers);
            order.verify(covers).select(Topic.DRONE,f.actor);
            order.verify(f.cloud).reviewFinal(any());
            assertThat(reviewOf(new Draft(title,body),f.cover).originalAuthor()).isEqualTo("署名作者");
            verify(covers,times(1)).select(any(),any());
            verify(f.cloud,never()).compose(any());
            assertThat(reads.findArticle(row.articleId(),"370100",f.desk.now()).coverUrl()).isEqualTo(f.cover);
            assertThat(reads.findBlocks(row.articleId()).toString()).contains(body,"署名作者");
        });
    }

    @Test void licensedSummarySelectsItsThemeBeforeFinalReview() {
        run(true, () -> {
            f.desk.submit(f.actor,new SelectionDesk.Material(f.source(),Topic.DRONE,"无人机云台升级",f.url,
                    f.now.minusDays(1),f.facts,null,"TECHNOLOGY",true));
            assertThat(job.processOne()).isTrue();
            var row=f.desk.list(f.actor,null,SelectionDesk.Status.PUBLISHED,1,10).items().getFirst();
            assertThat(row.publishingKind()).isEqualTo("SUMMARY");
            assertThat(row.coverKind()).isEqualTo("THEME");
            var order=inOrder(f.cloud,covers);
            order.verify(f.cloud).compose(f.facts);
            order.verify(covers).select(Topic.DRONE,f.actor);
            order.verify(f.cloud).reviewFinal(any());
            assertThat(reviewOf(f.draft,f.cover).evidence()).isEqualTo(f.facts);
            assertThat(reads.findArticle(row.articleId(),"370100",f.desk.now()).coverUrl()).isEqualTo(f.cover);
        });
    }

    @Test void photoOnlyLicensePreservesCreditButStillWritesAndChecksSummary() {
        run(true, () -> {
            f.desk.submit(f.actor,new SelectionDesk.Material(f.source(),Topic.DRONE,"无人机云台升级",f.url,
                    f.now.minusDays(1),f.facts,originalImage,"TECHNOLOGY",true,false,true,null,"技术资料供图"));
            assertThat(job.processOne()).isTrue();
            var row=f.desk.list(f.actor,null,SelectionDesk.Status.PUBLISHED,1,10).items().getFirst();
            assertThat(row.publishingKind()).isEqualTo("SUMMARY");
            assertThat(row.coverKind()).isEqualTo("ORIGINAL");
            verify(f.cloud).compose(f.facts);
            var review = reviewOf(f.draft,originalImage);
            assertThat(review.imageCredit()).isEqualTo("技术资料供图");
            assertThat(review.reprintAuthorized()).isFalse();
            verify(covers,never()).select(any(),any());
            assertThat(reads.findBlocks(row.articleId()).toString()).contains("摘要由 AI 生成","技术资料供图");
        });
    }

    @Test void missingThemePublishesReviewedReprintTextAndRespectsSourceRevocation() {
        run(true, () -> {
            noTheme();
            UUID source = f.source();
            f.desk.submit(f.actor,material(source,"云台调节介绍","云台调节说明。",false));
            assertThat(job.processOne()).isTrue();
            var order=inOrder(f.cloud,covers);
            order.verify(covers).select(Topic.DRONE,f.actor);
            order.verify(f.cloud).reviewFinal(any());
            var review = reviewOf(new Draft("云台调节介绍","云台调节说明。"),null);
            assertThat(review.originalAuthor()).isEqualTo("署名作者");
            verify(f.cloud,never()).compose(any());
            var row = assertTextOnly("REPRINT","云台调节介绍");
            assertThat(reads.findBlocks(row.articleId()).toString()).contains("署名作者","云台调节说明。",f.url);
            f.desk.revoke(f.actor,source);
            assertInvisible(row.articleId());
        });
    }

    @Test void missingThemePublishesOnlyReviewedSummaryText() {
        run(true, () -> {
            noTheme();
            f.desk.submit(f.actor,new SelectionDesk.Material(f.source(),Topic.DRONE,"无人机云台升级",f.url,
                    f.now.minusDays(1),f.facts,null,"TECHNOLOGY",true));
            assertThat(job.processOne()).isTrue();
            var order=inOrder(f.cloud,covers);
            order.verify(f.cloud).compose(f.facts);
            order.verify(covers).select(Topic.DRONE,f.actor);
            order.verify(f.cloud).reviewFinal(any());
            reviewOf(f.draft,null);
            var row = assertTextOnly("SUMMARY",f.draft.title());
            assertThat(reads.findBlocks(row.articleId()).toString()).contains("摘要由 AI 生成",f.draft.body(),f.url);
        });
    }

    private void noTheme() {
        when(covers.ready()).thenReturn(false);
        when(covers.select(any(),any())).thenReturn(null);
    }

    private SelectionDesk.Item assertTextOnly(String kind, String title) {
        var items = f.desk.list(f.actor,null,SelectionDesk.Status.PUBLISHED,1,10).items();
        assertThat(items).hasSize(1);
        var row = items.getFirst();
        assertThat(row.publishingKind()).isEqualTo(kind);
        assertThat(row.coverKind()).isEqualTo("TEXT_ONLY");
        assertThat(f.db.sql("""
                SELECT EXISTS(SELECT 1 FROM content_news_selection WHERE id=? AND cover_url IS NULL
                    AND cover_kind IS NULL AND verification_id='final-check' AND moderation_id=verification_id)
                """).param(row.id()).query(Boolean.class).single()).isTrue();
        var now = f.desk.now();
        var detail = reads.findArticle(row.articleId(),"370100",now);
        assertThat(detail.title()).isEqualTo(title);
        assertThat(detail.coverUrl()).isNull();
        assertThat(news.inCategory("370500",now,"TECHNOLOGY",10,0)).singleElement().satisfies(article -> {
            assertThat(article.id()).isEqualTo(row.articleId());
            assertThat(article.coverUrl()).isNull();
        });
        assertThat(reads.findFeedPage("370100","KNOWLEDGE",null,now,10,0))
                .extracting(ContentMapper.ArticleRow::id).containsExactly(row.articleId());
        return row;
    }

    private void assertInvisible(UUID article) {
        var now = f.desk.now();
        assertThat(reads.findArticle(article,"370100",now)).isNull();
        assertThat(news.inCategory("370500",now,"TECHNOLOGY",10,0)).isEmpty();
        assertThat(reads.findFeedPage("370100","KNOWLEDGE",null,now,10,0)).isEmpty();
    }

    @Test void ordinaryPlatformDraftCannotUseSelectionExemptionEvenWithTheSameAuthorAndLabels() {
        run(true, () -> {
            var operator = new Operator(f.actor,"资讯自动发布");
            var draft = new ArticleDraft("KNOWLEDGE",f.draft.title(),new AuthorDraft("PLATFORM",null,"人人低空"),
                    null,null,false,List.of(new BlockDraft("PARAGRAPH",f.draft.body(),List.of(),null,null,null)),
                    List.of(),new NewsSettings("TECHNOLOGY","公开资料 · AI 生成",false,null));
            var saved = ops.createArticle(draft,operator);
            assertThat(saved.publishMissing()).containsExactly(ContentOpsService.MISSING_COVER);
            assertThatThrownBy(() -> ops.publishSelectedText(saved.articleId(),saved.version(),UUID.randomUUID(),operator))
                    .isInstanceOfSatisfying(OpsException.class, error ->
                            assertThat(error.error()).isEqualTo(ContentOpsError.SELECTION_MANAGED));
            assertThatThrownBy(() -> ops.publishArticle(saved.articleId(),saved.version(),null,operator))
                    .isInstanceOfSatisfying(OpsException.class, error -> {
                        assertThat(error.error()).isEqualTo(ContentOpsError.PUBLISH_INCOMPLETE);
                        assertThat(error.details()).containsEntry(OpsException.MISSING,List.of(ContentOpsService.MISSING_COVER));
                    });
            assertInvisible(saved.articleId());
        });
    }

    @Test void unapprovedThemeForLicensedMaterialCannotBeTreatedAsNoImage() {
        run(true, () -> {
            when(covers.permits(any(),eq(f.cover))).thenReturn(false);
            f.desk.submit(f.actor,material(f.source(),"云台调节介绍","云台调节说明。",false));
            assertThat(job.processOne()).isTrue();
            verify(covers).select(Topic.DRONE,f.actor);
            verify(f.cloud,never()).reviewFinal(any());
            assertBlocked();
        });
    }

    @Test void localTextRiskStopsBeforePictureSelectionOrFinalReview() {
        run(true, () -> {
            f.desk.submit(f.actor,material(f.source(),"无人机设备说明","点击购买享受限时促销优惠，添加微信。",false));
            assertThat(job.processOne()).isTrue();
            verify(covers,never()).select(any(),any());
            verify(f.cloud,never()).reviewFinal(any());
            assertBlocked();
        });
    }

    @Test void unsafeOriginalNeverFallsBackToATheme() {
        run(true, () -> {
            when(f.cloud.reviewFinal(any())).thenReturn(new Check(false,"unsafe"));
            f.desk.submit(f.actor,material(f.source(),"无人机设备说明","云台调节说明。",true));
            assertThat(job.processOne()).isTrue();
            reviewOf(new Draft("无人机设备说明","云台调节说明。"),originalImage);
            verify(f.cloud,never()).revise(any(),any(),any());
            verify(covers,never()).select(any(),any());
            assertBlocked();
        });
    }

    @Test void unsafeThemeStopsWithoutSelectingAnotherPicture() {
        run(true, () -> {
            when(f.cloud.reviewFinal(any())).thenReturn(new Check(false,"unsafe"));
            f.desk.submit(f.actor,material(f.source(),"无人机设备说明","云台调节说明。",false));
            assertThat(job.processOne()).isTrue();
            verify(covers,times(1)).select(any(),any());
            reviewOf(new Draft("无人机设备说明","云台调节说明。"),f.cover);
            assertBlocked();
        });
    }

    private void assertBlocked() {
        assertThat(f.desk.list(f.actor,null,SelectionDesk.Status.BLOCKED,1,10).total()).isEqualTo(1);
        assertThat(f.db.sql("SELECT count(*) FROM content_article").query(Integer.class).single()).isZero();
    }

    private Research official(boolean recheck) {
        return new Research(study.title(),study.category(),study.publishedAt(),"大疆"+f.facts,
                new Hit("大疆无人机云台产品说明","https://www.dji.com/cn/newsroom/news/example"),
                null,study.traceId(),recheck);
    }

    private void discover(Research item) {
        when(f.cloud.research(anyString())).thenReturn(Optional.of(item));
        f.desk.queue(f.actor);
        assertThat(job.searchOne()).isTrue();
    }

    @Test void newOfficialSearchCitesItsOnlySourceAndPersistsOneRealReceipt() {
        run(true, () -> {
            noTheme();
            var item = official(false);
            when(f.cloud.compose(item.facts())).thenReturn(f.draft);
            discover(item);
            assertThat(job.processOne()).isTrue();
            var row = assertTextOnly("WEB",f.draft.title());
            assertThat(row.url()).isEqualTo(item.primary().url());
            assertThat(row.secondaryUrl()).isNull();
            assertThat(reads.findBlocks(row.articleId())).extracting(ContentMapper.BlockRow::text)
                    .containsExactly("本文由 AI 根据公开资料生成",f.draft.body(),
                            "主要资料发布日期 "+item.publishedAt().atZoneSameInstant(SelectionWorker.BEIJING).toLocalDate(),
                            item.primary().url());
            var review = reviewOf(f.draft,null);
            assertThat(review.primary()).isEqualTo(item.primary());
            assertThat(review.secondary()).isNull();
            assertThat(review.publishedAt()).isEqualTo(item.publishedAt());
            assertThat(review.evidence()).isEqualTo(item.facts());
            assertThat(f.db.sql("""
                    SELECT EXISTS(SELECT 1 FROM content_news_selection WHERE id=? AND NOT recheck_required
                        AND secondary_url IS NULL AND secondary_title IS NULL AND research_id='web-search'
                        AND verification_id='final-check' AND moderation_id=verification_id AND recheck_id IS NULL
                        AND model=?)
                    """).params(row.id(),NewsIntelligence.REVIEW_MODEL).query(Boolean.class).single()).isTrue();
        });
    }

    @Test void untrustedSingleSourceNeverReachesWriting() {
        run(true, () -> {
            discover(new Research(study.title(),study.category(),study.publishedAt(),official(false).facts(),
                    new Hit("大疆无人机云台产品说明","https://www.dji.com.example.org/cn/newsroom/news/example"),
                    null,study.traceId(),false));
            assertThat(job.processOne()).isFalse();
            verify(f.cloud,never()).compose(any());
            verify(covers,never()).select(any(),any());
        });
    }

    @Test void newSearchRequiringSeparateOnlineRecheckDoesNotEnterTheQueue() {
        run(true, () -> {
            discover(official(true));
            assertThat(f.desk.list(f.actor,null,null,1,10).items()).isEmpty();
            assertThat(job.processOne()).isFalse();
            verify(covers,never()).select(any(),any());
            verify(f.cloud,never()).compose(any());
            verify(f.cloud,never()).reviewFinal(any());
        });
    }

    @Test void twoSourcesAndFinalImageReachTheSameReview() {
        run(true, () -> {
            discover(study);
            assertThat(job.processOne()).isTrue();
            var review = reviewOf(f.draft,f.cover);
            assertThat(review.primary()).isEqualTo(study.primary());
            assertThat(review.secondary()).isEqualTo(study.secondary());
            assertThat(review.evidence()).isEqualTo(study.facts());
            var row = f.desk.list(f.actor,null,SelectionDesk.Status.PUBLISHED,1,10).items().getFirst();
            assertThat(reads.findBlocks(row.articleId())).extracting(ContentMapper.BlockRow::text)
                    .contains(study.primary().url(),study.secondary().url());
            assertThat(f.db.sql("""
                    SELECT EXISTS(SELECT 1 FROM content_news_selection WHERE id=? AND NOT recheck_required
                        AND recheck_id IS NULL AND verification_id='final-check' AND moderation_id=verification_id)
                    """).param(row.id()).query(Boolean.class).single()).isTrue();
        });
    }

    @Test void finalReviewCannotBeSkippedForTwoSources() {
        run(true, () -> {
            discover(study);
            when(f.cloud.reviewFinal(any())).thenReturn(new Check(false,"unsafe"));
            assertThat(job.processOne()).isTrue();
            reviewOf(f.draft,f.cover);
            assertBlocked();
        });
    }

    @ParameterizedTest
    @ValueSource(booleans={false,true})
    void finalReviewCannotReuseTheDiscoveryReceipt(boolean singleSource) {
        run(true, () -> {
            var item = singleSource ? official(false) : study;
            when(f.cloud.compose(item.facts())).thenReturn(f.draft);
            discover(item);
            when(f.cloud.reviewFinal(any())).thenReturn(new Check(true,study.traceId()));
            assertThat(job.processOne()).isTrue();
            reviewOf(f.draft,f.cover);
            assertBlocked();
        });
    }

    @Test void oldWebTaskRequiringOnlineRecheckStaysPrivateWithOriginalFlagAndNoInventedReceipt() {
        run(true, () -> {
            discover(study);
            assertThat(f.db.sql("UPDATE content_news_selection SET recheck_required=DEFAULT WHERE mode='WEB'")
                    .update()).isEqualTo(1);
            assertThat(job.processOne()).isTrue();
            verify(f.cloud,never()).compose(any());
            verify(f.cloud,never()).reviewFinal(any());
            assertBlocked();
            assertThat(f.db.sql("""
                    SELECT EXISTS (SELECT 1 FROM content_news_selection WHERE recheck_required
                         AND research_id='web-search' AND recheck_id IS NULL AND verification_id IS NULL
                         AND moderation_id IS NULL AND reason LIKE '%重新检索%')
                    """).query(Boolean.class).single()).isTrue();
        });
    }

    @ParameterizedTest
    @ValueSource(strings={""," ","invalid-issue","no-id","no-receipt","oversized"})
    void incompleteOrContradictoryVerdictsCannotStartAnotherAttempt(String type) {
        run(true, () -> {
            var result = switch (type) {
                case "invalid-issue" -> new Check(true,"halt",Revision.SCOPE);
                case "no-id" -> new Check(true,null);
                case "no-receipt" -> null;
                case "oversized" -> new Check(true,"x".repeat(181));
                default -> new Check(true,type);
            };
            when(f.cloud.reviewFinal(any())).thenReturn(result);
            discover(study);
            assertThat(job.processOne()).isTrue();
            reviewOf(f.draft,f.cover);
            verify(f.cloud,never()).revise(any(),any(),any());
            assertBlocked();
        });
    }

    @Test void copiedParagraphsMustBeCorrectedBeforeReviewAndCannotLoop() {
        run(true, () -> {
            var copied = new Draft("无人机云台功能说明",f.facts);
            when(f.cloud.compose(f.facts)).thenReturn(copied);
            when(f.cloud.revise(f.facts,copied,Revision.ORIGINALITY)).thenReturn(copied);
            discover(study);
            assertThat(job.processOne()).isTrue();
            verify(f.cloud).revise(f.facts,copied,Revision.ORIGINALITY);
            verify(f.cloud,never()).reviewFinal(any());
            assertBlocked();
        });
    }

    @Test void aSingleLocalCorrectionCanReachFinalReviewWithOnlyTheCorrectedDraft() {
        run(true, () -> {
            var first = new Draft("无人机续航三十分钟",f.draft.body()+"续航时间为 30 分钟。");
            when(f.cloud.compose(f.facts)).thenReturn(first);
            when(f.cloud.revise(f.facts,first,Revision.PARAMETERS)).thenReturn(f.draft);
            discover(study);
            assertThat(job.processOne()).isTrue();
            var order = inOrder(f.cloud);
            order.verify(f.cloud).compose(f.facts);
            order.verify(f.cloud).revise(f.facts,first,Revision.PARAMETERS);
            order.verify(f.cloud).reviewFinal(any());
            reviewOf(f.draft,f.cover);
            var row = f.desk.list(f.actor,null,SelectionDesk.Status.PUBLISHED,1,10).items().getFirst();
            assertThat(row.generatedTitle()).isEqualTo(f.draft.title());
            assertThat(f.db.sql("SELECT verification_id FROM content_news_selection WHERE id=?")
                    .param(row.id()).query(String.class).single()).isEqualTo("final-check");
        });
    }

    @ParameterizedTest
    @ValueSource(booleans={false,true})
    void anInvalidCorrectionNeverReachesFinalReviewOrTriggersFurtherCorrections(boolean malformed) {
        run(true, () -> {
            when(f.cloud.compose(f.facts)).thenThrow(new DraftFormatException(Revision.LENGTH));
            var next = malformed ? new Draft("云台升级","字数不足") : new Draft("云台调节位置更新说明",f.draft.body()+"新增 12 个选项。");
            when(f.cloud.revise(f.facts,null,Revision.LENGTH)).thenReturn(next);
            discover(study);
            assertThat(job.processOne()).isTrue();
            verify(f.cloud).revise(f.facts,null,Revision.LENGTH);
            verify(f.cloud,never()).reviewFinal(any());
            assertBlocked();
        });
    }

    @Test void safetyRefusalDoesNotStartARewrite() {
        run(true, () -> {
            when(f.cloud.reviewFinal(any())).thenReturn(new Check(false,"rejected",Revision.ORIGINALITY));
            discover(study);
            assertThat(job.processOne()).isTrue();
            verify(f.cloud,never()).revise(anyString(),any(),any());
            reviewOf(f.draft,f.cover);
            assertBlocked();
        });
    }

    @Test void noContractNeededForScheduledDiscoveryPublicationAndSingleWithdrawal() {
        run(true, () -> {
            var page = f.desk.list(f.actor,null,null,1,20);
            assertThat(page.sources()).isEmpty();
            assertThat(page.webEnabled() && page.canSearch() && page.coverReady()).isTrue();
            assertThat(f.desk.enqueue(null)).isTrue();
            f.desk.queue(f.actor);
            for (int i=0; i<10; i++) assertThat(job.searchOne()).isTrue();
            assertThat(job.searchOne()).isFalse();
            verify(f.cloud,never()).search(any(),any());
            assertThat(job.processOne()).isTrue();
            assertThat(job.processOne()).isFalse();
            var web = f.desk.list(f.actor,null, SelectionDesk.Status.PUBLISHED,1,20).items();
            assertThat(web).hasSize(1);
            var item = web.getFirst();
            assertThat(item.mode()).isEqualTo("WEB");
            assertThat(item.coverKind()).isEqualTo("THEME");
            verify(covers,atLeastOnce()).select(any(),eq(f.actor));
            reviewOf(f.draft,f.cover);
            assertThat(item.sourceId()).isNull();
            assertThat(item.secondaryUrl()).isEqualTo(study.secondary().url());
            assertThat(item.generatedTitle()).isEqualTo(f.draft.title());
            var article = item.articleId();
            assertThat(reads.findArticle(article,"370100",f.desk.now()).newsSource()).contains("AI");
            assertThat(reads.findBlocks(article)).extracting(ContentMapper.BlockRow::text)
                    .contains(study.primary().url(),study.secondary().url(),f.draft.body());
            assertThat(f.db.sql("SELECT count(*) FROM content_news_source").query(Integer.class).single()).isZero();
            f.desk.withdraw(f.actor, item.id());
            assertThat(reads.findArticle(article,"370500",f.desk.now())).isNull();
        });
    }

    @Test void previewHasSummaryButNoPublicArticle() {
        run(false, () -> {
            f.desk.queue(f.actor);
            assertThat(job.searchOne()).isTrue();
            assertThat(job.processOne()).isTrue();
            var row=f.desk.list(f.actor,null,null,1,10).items().getFirst();
            assertThat(row.reason()).contains("试跑");
            assertThat(row.summary()).isEqualTo(f.draft.body());
            assertThat(row.articleId()).isNull();
        });
    }

    @Test void optionalLicensedSearchDoesNotBlockWebOrWithdrawItsArticle() {
        run(true, () -> {
            var source = f.source();
            when(f.cloud.search(any(),anyList())).thenReturn(java.util.List.of(
                    new Hit(study.title(), f.url)));
            f.desk.queue(f.actor);
            for (int i=0; i<20; i++) assertThat(job.searchOne()).isTrue();
            verify(f.cloud,times(10)).research(anyString());
            verify(f.cloud,times(10)).search(anyString(),anyList());
            assertThat(job.processOne()).isTrue();
            var row = f.desk.list(f.actor,null,SelectionDesk.Status.PUBLISHED,1,10).items().getFirst();
            assertThat(row.mode()).isEqualTo("WEB");
            assertThat(f.desk.list(f.actor,null,SelectionDesk.Status.FOUND,1,10).items()).hasSize(1);
            f.desk.revoke(f.actor,source);
            assertThat(reads.findArticle(row.articleId(),"370500", f.desk.now())).isNotNull();
        });
    }

    @Test void webKeepsThirtyDaysButRejectsEarlierAndFutureDates() {
        var boundary = f.now.minusDays(30);
        var candidate = new Research(study.title(),study.category(),boundary,study.facts(),study.primary(),
                study.secondary(),study.traceId(),false);
        assertThat(WebSelection.valid(candidate,f.now)).isTrue();
        assertThat(WebSelection.valid(candidate,f.now.plusSeconds(1))).isFalse();
        assertThat(WebSelection.valid(candidate,boundary.minusSeconds(1))).isFalse();
        run(true, () -> {
            var older = new Research(study.title(),study.category(),f.now.minusDays(29).withNano(0),
                    study.facts(),study.primary(),study.secondary(),study.traceId(),false);
            discover(older);
            assertThat(job.processOne()).isTrue();
            assertThat(reviewOf(f.draft,f.cover).publishedAt()).isEqualTo(older.publishedAt());
            assertThat(news.count("370100",f.desk.now(),"TECHNOLOGY")).isEqualTo(1);
        });
    }

    @Test void licensedItemsWithinOneWeekComeBeforeOlderItemsAtEqualRightsPriority() {
        run(false, () -> {
            var source = f.source();
            var old = new SelectionDesk.Material(source,Topic.DRONE,"云台设备调整说明",f.url+"/old",
                    f.now.minusDays(29),f.facts,f.cover,"TECHNOLOGY",true);
            var expired = new SelectionDesk.Material(source,Topic.DRONE,"云台设备升级资料",f.url+"/expired",
                    f.now.minusDays(31),f.facts,f.cover,"TECHNOLOGY",true);
            assertThatThrownBy(() -> f.desk.submit(f.actor,expired)).isInstanceOf(IllegalArgumentException.class);
            f.desk.submit(f.actor,old);
            f.desk.submit(f.actor,f.original(source));
            assertThat(job.processOne()).isTrue();
            assertThat(f.desk.list(f.actor,null,SelectionDesk.Status.READY,1,10).items())
                    .extracting(SelectionDesk.Item::url).containsExactly(old.url());
            assertThat(job.processOne()).isTrue();
            assertThat(f.desk.list(f.actor,null,SelectionDesk.Status.BLOCKED,1,10).items())
                    .hasSize(2).allSatisfy(item -> assertThat(item.reason()).contains("试跑通过"));
            verify(f.cloud,times(2)).reviewFinal(any());
            assertThat(news.count("370100",f.desk.now(),"TECHNOLOGY")).isZero();
        });
    }

    @Test void subdomainsAndExpiredEvidenceCannotReachWritingStage() {
        run(true, () -> {
            var related = new Research(study.title(),study.category(),study.publishedAt(),study.facts(),
                    study.primary(),new Hit("同站镜像","https://other.example.org/spec"),study.traceId(),false);
            var old = new Research(study.title(),study.category(),f.now.minusDays(31),study.facts(),
                    study.primary(),study.secondary(),study.traceId(),false);
            when(f.cloud.research(anyString())).thenReturn(Optional.of(related)).thenReturn(Optional.of(old));
            f.desk.queue(f.actor);
            job.searchOne();
            job.searchOne();
            assertThat(job.processOne()).isFalse();
            verify(f.cloud,never()).compose(anyString());
        });
    }

    @Test void contradictorySourcesRejectedAtFinalReviewStayPrivate() {
        run(true, () -> {
            when(f.cloud.reviewFinal(any())).thenReturn(new Check(false,"disagreement"));
            f.desk.queue(f.actor);
            job.searchOne();
            assertThat(job.processOne()).isTrue();
            reviewOf(f.draft,f.cover);
            assertThat(f.desk.list(f.actor,null,null,1,10).items().getFirst().status()).isEqualTo("BLOCKED");
        });
    }

    @Test void webWithoutCoverEntersReadyAndPublishesAfterResearchAndTextChecks() {
        run(true, () -> {
            noTheme();
            f.desk.queue(f.actor);
            assertThat(job.searchOne()).isTrue();
            var pending = f.desk.list(f.actor,null,SelectionDesk.Status.READY,1,10).items();
            assertThat(pending).hasSize(1);
            assertThat(pending.getFirst().mode()).isEqualTo("WEB");
            assertThat(pending.getFirst().articleId()).isNull();
            verify(f.cloud,never()).reviewFinal(any());
            assertThat(job.processOne()).isTrue();
            var order=inOrder(f.cloud);
            order.verify(f.cloud).compose(f.facts);
            order.verify(f.cloud).reviewFinal(any());
            reviewOf(f.draft,null);
            var row = assertTextOnly("WEB",f.draft.title());
            assertThat(row.id()).isEqualTo(pending.getFirst().id());
            assertThat(reads.findBlocks(row.articleId())).extracting(ContentMapper.BlockRow::text)
                    .contains(study.primary().url(),study.secondary().url(),f.draft.body());
            f.desk.withdraw(f.actor,row.id());
            assertInvisible(row.articleId());
        });
    }

    @Test void webWithoutCoverStillRequiresTextSafety() {
        run(true, () -> {
            noTheme();
            when(f.cloud.reviewFinal(any())).thenReturn(new Check(false,"unsafe"));
            f.desk.queue(f.actor);
            assertThat(job.searchOne()).isTrue();
            assertThat(job.processOne()).isTrue();
            reviewOf(f.draft,null);
            assertBlocked();
        });
    }

    @Test void revokedOperatorCannotPublishPendingTextOnlyResearchOrSearchAgain() {
        run(true, () -> {
            noTheme();
            f.desk.queue(f.actor);
            assertThat(job.searchOne()).isTrue();
            when(accounts.findBySubjectId(f.actor)).thenReturn(Optional.empty());
            assertThat(f.desk.list(f.actor,null,null,1,10).canSearch()).isFalse();
            assertThat(job.processOne()).isTrue();
            assertBlocked();
            job.searchOne();
            verify(f.cloud,times(1)).research(any());
            verify(f.cloud,never()).compose(any());
        });
    }

    @Test void invalidWebCoverCannotTurnIntoTextOnlyPublication() {
        run(true, () -> {
            when(f.media.isUploadedUrl(f.cover,false)).thenReturn(false);
            f.desk.queue(f.actor);
            assertThat(job.searchOne()).isTrue();
            job.processOne();
            verify(f.cloud,never()).reviewFinal(any());
            assertBlocked();
        });
    }

    @Test void previouslySelectedWebCoverMustStillBeValidWhenClaimed() {
        run(true, () -> {
            f.desk.queue(f.actor);
            assertThat(job.searchOne()).isTrue();
            when(covers.permits(any(),eq(f.cover))).thenReturn(false);
            assertThat(job.processOne()).isTrue();
            verify(f.cloud,never()).reviewFinal(any());
            assertBlocked();
        });
    }

    @Test void badImageVerdictAndLostRoleDuringReviewCannotReachArticleTable() {
        for (boolean demoted : new boolean[]{false,true}) run(true, () -> {
            f.desk.queue(f.actor);
            job.searchOne();
            when(f.cloud.reviewFinal(any())).thenAnswer(invocation -> {
                if (demoted) when(accounts.findBySubjectId(f.actor)).thenReturn(Optional.empty());
                return new Check(demoted,"green");
            });
            assertThat(job.processOne()).isTrue();
            assertThat(f.db.sql("SELECT count(*) FROM content_article").query(Integer.class).single()).isZero();
        });
    }
}
