package com.lowaltitude.inspection.content.application.selection;

import static com.lowaltitude.inspection.content.application.selection.SelectionDesk.*;
import static com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.lowaltitude.inspection.content.application.NewsIntelligence;
import com.lowaltitude.inspection.content.application.NewsIntelligence.*;
import com.lowaltitude.inspection.content.application.ops.ContentOpsService;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.*;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL", matches = ".+")
class SelectionPostgresTest {
    final String url = "https://device.example.org/guide";
    final String cover = "https://assets.example.org/ops-media/" + UUID.randomUUID() + ".jpg";
    final String facts = "无人机云台功能更新说明，请参考设备功能详情。".repeat(10);
    final Draft draft = new Draft("无人机云台功能说明","无人机更新了云台功能。使用者可在设备资料中核对适用范围，确认手头设备是否支持这次调整。各机型的具体变化应以对应的功能说明为准。");
    final NewsIntelligence cloud = mock(NewsIntelligence.class);
    final OpsMediaService media = mock(OpsMediaService.class);
    final ContentOpsService ops = mock(ContentOpsService.class);
    final Clock clock = Clock.systemUTC();
    final OffsetDateTime now = OffsetDateTime.now(clock);
    TransactionTemplate tx;
    JdbcClient db;
    UUID actor;
    SelectionDesk desk;

    @BeforeEach void setup() {
        var ds = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"),System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        db = JdbcClient.create(ds);
        assertThat(db.sql("select current_database()").query(String.class).single()).startsWith("inspection_e2e");
        tx = new TransactionTemplate(new DataSourceTransactionManager(ds));
        actor = db.sql("select id from identity_user limit 1").query(UUID.class).single();
        when(media.isUploadedUrl(cover,false)).thenReturn(true);
        when(cloud.ready()).thenReturn(true);
        when(cloud.compose(any())).thenReturn(draft);
        when(cloud.reviewFinal(any())).thenReturn(new Check(true,"review-final"));
        desk = new SelectionDesk(db,media,clock,Optional.of(cloud),actor.toString(),true,5,activeOperator());
    }

    WebSelection activeOperator() {
        var web = mock(WebSelection.class);
        when(web.active(actor)).thenReturn(true);
        return web;
    }

    UUID source() {
        desk.register(actor,new Grant("技术资料","device.example.org","试点合同",now.plusDays(5),true));
        return desk.list(actor,null,null,1,20).sources().stream()
                .filter(s -> s.domain().equals("device.example.org")).findFirst().orElseThrow().id();
    }

    Material original(UUID id) {
        return new Material(id,DRONE,"无人机产品功能介绍",url,now.minusDays(1),facts,cover,"TECHNOLOGY",true);
    }

    @Test void unlicensedWrongAccountDuplicateAndRevokedStayPrivate() {
        tx.executeWithoutResult(t -> {
            t.setRollbackOnly();
            UUID id = source();
            assertThatThrownBy(() -> desk.submit(UUID.randomUUID(),original(id))).isInstanceOf(org.springframework.security.access.AccessDeniedException.class);
            assertThatThrownBy(() -> desk.register(actor,new Grant("测试来源","bad.example.org","无授权",now.plusDays(1),false)))
                    .isInstanceOf(IllegalArgumentException.class);
            desk.submit(actor,original(id));
            assertThatThrownBy(() -> desk.submit(actor,original(id))).isInstanceOf(OpsException.class);
            desk.revoke(actor,id);
            assertThat(desk.list(actor,DRONE,Status.WITHDRAWN,1,20).items()).anyMatch(i -> i.url().equals(url));
            assertThatThrownBy(() -> desk.submit(actor,original(id))).isInstanceOf(OpsException.class);
        });
    }

    @Test void scheduledSearchOnlyCreatesLeadsAndSkipsExternalHosts() {
        tx.executeWithoutResult(t -> {
            t.setRollbackOnly();
            source();
            when(cloud.search(any(),anyList())).thenReturn(List.of(new Hit("无人机产品功能介绍",url),new Hit("其它","https://unsafe.example.org")));
            desk.queue(actor);
            desk.queue(actor);
            var job = new SelectionWorker(desk,ops,tx);
            for(int i=0;i<11;i++) job.searchOne();
            var page = desk.list(actor,null,Status.FOUND,1,20);
            assertThat(page.items()).filteredOn(i -> i.url().equals(url)).hasSize(1);
            assertThat(page.counts()).containsEntry(ROBOT,2L).containsEntry(DRONE,4L).containsEntry(LOW_ALTITUDE,4L);
            verify(cloud,never()).compose(any());
        });
    }

    @Test void consecutiveFourHourSearchesReachEveryGroupEvenWhenThereAreTwoGroups() {
        tx.executeWithoutResult(t -> {
            t.setRollbackOnly();
            for (int i=0;i<26;i++) {
                desk.register(actor,new Grant("设备资料","s"+i+".example.org","试点合同",now.plusDays(2),true));
            }
            var domains = new HashSet<String>();
            when(cloud.search(any(),anyList())).thenAnswer(call -> {
                List<String> sites = call.getArgument(1);
                assertThat(sites).hasSizeLessThanOrEqualTo(25);
                domains.addAll(sites);
                return List.of();
            });
            for (int hours : List.of(0,4)) {
                var fixed = Clock.fixed(now.plusHours(hours).toInstant(),ZoneOffset.UTC);
                var batch = new SelectionDesk(db,media,fixed,Optional.of(cloud),actor.toString(),false,5,activeOperator());
                batch.queue(actor);
                var worker = new SelectionWorker(batch,ops,tx);
                for (int i=0;i<10;i++) assertThat(worker.searchOne()).isTrue();
            }
            assertThat(domains).hasSize(26);
        });
    }

    @Test void unavailableModerationAndTrialRunNeverPublish() {
        tx.executeWithoutResult(t -> {
            t.setRollbackOnly();
            desk.submit(actor,original(source()));
            when(cloud.reviewFinal(any())).thenThrow(new IllegalStateException("credential must not leak"));
            new SelectionWorker(desk,ops,tx).processOne();
            var page = desk.list(actor,DRONE,Status.BLOCKED,1,20);
            assertThat(page.items().getFirst().reason()).doesNotContain("credential");
            verifyNoInteractions(ops);
        });
    }

    @Test void licensedFeedOnlyFillsExactSearchHitAndDryRunCannotPublish() {
        tx.executeWithoutResult(t -> {
            t.setRollbackOnly();
            var id=source();
            var trial = new SelectionDesk(db,media,clock,Optional.of(cloud),actor.toString(),false,5,activeOperator());
            var job = new SelectionWorker(trial,ops,tx);
            when(cloud.search(any(),anyList())).thenReturn(List.of(new Hit("无人机产品功能介绍",url)));
            trial.queue(actor);
            job.searchOne();
            var feed = new LicensedFeed(trial,"",new com.fasterxml.jackson.databind.ObjectMapper());
            var json = """
                [{"url":"%s","title":"无人机产品功能介绍","publishedAt":"%s","category":"TECHNOLOGY","content":"%s"}]
                """.formatted(url,now.minusDays(1),facts);
            feed.accept(id,cover,json.replace("/guide","/other"));
            assertThat(job.processOne()).isFalse();
            feed.accept(id,cover,json);
            assertThat(job.processOne()).isTrue();
            assertThat(desk.list(actor,null,Status.BLOCKED,1,20).items().getFirst().reason()).contains("试跑");
            verifyNoInteractions(ops);
        });
    }

    @Test void verifiedMaterialIsPublishedOnceAndRevokeRemovesAccess() {
        tx.executeWithoutResult(t -> {
            t.setRollbackOnly();
            var id = source();
            desk.submit(actor,original(id));
            UUID articleId = UUID.randomUUID();
            var article = mock(OpsArticleView.class);
            when(article.articleId()).thenReturn(articleId);
            when(ops.createArticle(any(),any())).thenAnswer(inv -> {
                ArticleDraft body = inv.getArgument(0);
                assertThat(body.news().source()).contains("AI");
                assertThat(body.news().expiresAt().toInstant()).isBefore(now.plusDays(6).toInstant());
                assertThat(body.refs()).isEmpty();
                db.sql("""
                        INSERT INTO content_article(id,kind,title,author_kind,author_name,status,published_at)
                        VALUES (?,'KNOWLEDGE','自动发布测试','PLATFORM','平台','PUBLISHED',now())
                        """).param(articleId).update();
                return article;
            });
            var job = new SelectionWorker(desk,ops,tx);
            job.processOne();
            job.processOne();
            verify(ops,times(1)).publishArticle(eq(articleId),anyInt(),isNull(),any());
            assertThat(desk.list(actor,null,Status.PUBLISHED,1,20).items()).anyMatch(i -> articleId.equals(i.articleId()));
            desk.revoke(actor,id);
            assertThat(db.sql("SELECT status FROM content_article WHERE id=?").param(articleId).query(String.class).single())
                    .isEqualTo("OFFLINE");
        });
    }
}
