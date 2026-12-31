package com.lowaltitude.inspection.content.application.selection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Check;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Hit;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Research;
import com.lowaltitude.inspection.content.application.ops.ContentOpsService;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

/** 每个场景独立空 schema、事务回滚。重建服务模拟切换配置重启，仅沿用同一批数据库记录。 */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL",
        matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class SelectionPublicationGuardPostgresTest {
    private final SelectionPostgresTest f = new SelectionPostgresTest();
    private final IdentityAccountPort accounts = mock(IdentityAccountPort.class);
    private final WebCovers covers = mock(WebCovers.class);
    private ContentOpsService ops;
    private ContentNewsMapper news;
    private SelectionWorker worker;

    @Test void licensedSummaryWithSuppliedCoverCannotPublishAfterOperatorIsDisabled() {
        run(true, () -> {
            submit();
            operator(IdentityAccountStatus.DISABLED, Set.of("PLATFORM_OPERATOR"));
            processPrivately();
            verify(f.cloud, never()).compose(any());
        });
    }

    @Test void licensedSummaryWithSuppliedCoverRechecksRoleAfterModeration() {
        run(true, () -> {
            submit();
            when(f.cloud.reviewFinal(any())).thenAnswer(invocation -> {
                operator(IdentityAccountStatus.ACTIVE, Set.of());
                return new Check(true, "moderated");
            });
            processPrivately();
            verify(f.cloud).reviewFinal(argThat(review -> f.draft.equals(review.draft()) && f.cover.equals(review.coverUrl())));
        });
    }

    @Test void restartCannotPromoteLicensedMaterialSubmittedInPreview() {
        run(false, () -> {
            submit();
            restart(true);
            processPrivately();
        });
    }

    @Test void restartCannotPromotePendingWebSearchQueuedInPreview() {
        run(false, () -> {
            f.desk.queue(f.actor);
            restart(true);
            f.desk.queue(f.actor);
            assertThat(worker.searchOne()).isTrue();
            processPrivately();
        });
    }

    @Test void restartCannotPromotePreviewSearchThroughAutomaticLicensedSupply() {
        run(false, () -> {
            var source = f.source();
            restart(false, false);
            f.desk.queue(f.actor);
            restart(true, false);
            when(f.cloud.search(any(), anyList())).thenReturn(List.of(new Hit("无人机产品功能介绍", f.url)));
            assertThat(worker.searchOne()).isTrue();
            supply(source, f.url);
            processPrivately();
        });
    }

    @Test void automaticSupplyCannotUpgradeAWebLeadFromPreviewWhenCreatingALicensedRecord() {
        run(false, () -> {
            f.desk.register(f.actor, new SelectionDesk.Grant(
                    "厂商技术资料", "www.example.org", "测试授权", f.now.plusDays(5), true));
            var source = f.desk.list(f.actor, null, null, 1, 10).sources().getFirst().id();
            f.desk.queue(f.actor);
            assertThat(worker.searchOne()).isTrue();
            restart(true);
            supply(source, "https://www.example.org/guide");
            assertThat(f.db.sql("SELECT publish_allowed FROM content_news_selection ORDER BY mode")
                    .query(Boolean.class).list()).containsExactly(false, false);
            assertThat(worker.processOne()).isTrue();
            assertThat(worker.processOne()).isTrue();
            assertThat(f.desk.list(f.actor, null, SelectionDesk.Status.BLOCKED, 1, 10).items())
                    .hasSize(2).allSatisfy(row -> assertThat(row.reason()).contains("试跑"));
            assertThat(news.count("370100", f.desk.now(), "TECHNOLOGY")).isZero();
        });
    }

    @Test void completingALicensedLeadDuringPreviewCannotBeUndoneByRestart() {
        run(true, () -> {
            var source = f.source();
            restart(true, false);
            f.desk.queue(f.actor);
            when(f.cloud.search(any(), anyList())).thenReturn(List.of(new Hit("无人机产品功能介绍", f.url)));
            assertThat(worker.searchOne()).isTrue();
            assertThat(f.db.sql("SELECT publish_allowed FROM content_news_selection").query(Boolean.class).single()).isTrue();
            restart(false);
            f.desk.submit(f.actor, f.original(source));
            restart(true);
            processPrivately();
        });
    }

    @Test void legacySearchAndLeadWithoutExplicitPermissionCannotPublishAfterUpgrade() {
        run(true, () -> {
            var source = f.source();
            f.db.sql("""
                    INSERT INTO content_news_query(slot,ordinal,topic,query,web_actor)
                    VALUES (?,10,'DRONE','无人机云台',?)
                    """).params(f.now, f.actor).update();
            f.db.sql("""
                    INSERT INTO content_news_selection(id,source_id,topic,title,title_key,url,state,created_at)
                    VALUES (?,?,'DRONE','无人机产品功能介绍','无人机产品功能介绍',?,'FOUND',?)
                    """).params(UUID.randomUUID(), source, f.url, f.now).update();
            f.desk.submit(f.actor, f.original(source));
            processPrivately();
            assertThat(worker.searchOne()).isTrue();
            assertThat(worker.processOne()).isTrue();
            assertThat(f.desk.list(f.actor, null, SelectionDesk.Status.BLOCKED, 1, 10).items())
                    .hasSize(2).allSatisfy(row -> assertThat(row.reason()).contains("试跑"));
            assertThat(news.count("370100", f.desk.now(), "TECHNOLOGY")).isZero();
        });
    }

    private void supply(UUID source, String url) {
        var feed = new LicensedFeed(f.desk, "", new ObjectMapper());
        feed.accept(source, f.cover, """
                [{"url":"%s","title":"无人机产品功能介绍","publishedAt":"%s","category":"TECHNOLOGY","content":"%s"}]
                """.formatted(url, f.now.minusDays(1), f.facts));
    }

    @Test void restartCannotPromoteReadyWebResearchFromPreview() {
        run(false, () -> {
            f.desk.queue(f.actor);
            assertThat(worker.searchOne()).isTrue();
            assertThat(f.desk.list(f.actor, null, SelectionDesk.Status.READY, 1, 10).items()).hasSize(1);
            restart(true);
            processPrivately();
        });
    }

    @Test void disablingPublicationBeforeDispatchStillPreventsPublication() {
        run(true, () -> {
            submit();
            restart(false);
            processPrivately();
        });
    }

    @Test void enabledAndActiveOperatorCanStillPublishLicensedSummaryWithSuppliedCover() {
        run(true, () -> {
            submit();
            assertThat(worker.processOne()).isTrue();
            assertThat(news.count("370100", f.desk.now(), "TECHNOLOGY")).isEqualTo(1);
        });
    }

    private void submit() {
        f.desk.submit(f.actor, f.original(f.source()));
        assertThat(f.desk.list(f.actor, null, SelectionDesk.Status.READY, 1, 10).items()).hasSize(1);
    }

    private void processPrivately() {
        assertThat(worker.processOne()).isTrue();
        var item = f.desk.list(f.actor, null, null, 1, 10).items().getFirst();
        var visible = news.count("370100", f.desk.now(), "TECHNOLOGY");
        var events = f.db.sql("SELECT action FROM content_ops_change ORDER BY action").query(String.class).list();
        assertThat(visible).as("选稿状态 %s，发布记录 %s，公开资讯数量", item.status(), events).isZero();
        assertThat(item.articleId()).isNull();
        assertThat(item.status()).isEqualTo("BLOCKED");
        assertThat(events).isEmpty();
        assertThat(f.db.sql("SELECT count(*) FROM content_article").query(Long.class).single()).isZero();
    }

    private void operator(IdentityAccountStatus status, Set<String> roles) {
        when(accounts.findBySubjectId(f.actor)).thenReturn(Optional.of(new IdentityAccount(
                f.actor, "operator", "!", status, roles, null, Set.of(), 0)));
    }

    private void restart(boolean publish) {
        restart(publish, true);
    }

    private void restart(boolean publish, boolean enableWeb) {
        var web = new WebSelection(accounts, covers, enableWeb, f.actor.toString());
        f.desk = new SelectionDesk(f.db, f.media, f.clock, Optional.of(f.cloud), f.actor.toString(), publish, 5, web);
        worker = new SelectionWorker(f.desk, ops, f.tx);
        assertThat(f.desk.list(f.actor, null, null, 1, 10).autoPublish()).isEqualTo(publish);
    }

    private void run(boolean publish, Runnable assertions) {
        var source = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        f.tx = new TransactionTemplate(new DataSourceTransactionManager(source));
        f.tx.executeWithoutResult(status -> {
            status.setRollbackOnly();
            var jdbc = new JdbcTemplate(source);
            SelectionPublicationPostgresTest.isolate(jdbc);
            f.db = JdbcClient.create(jdbc);
            f.actor = UUID.randomUUID();
            jdbc.update("INSERT INTO identity_user(id, login_name, display_name, password_hash) VALUES(?,?,?,?)",
                    f.actor, f.actor.toString(), "测试运营", "!");
            operator(IdentityAccountStatus.ACTIVE, Set.of("PLATFORM_OPERATOR"));
            when(covers.ready()).thenReturn(true);
            when(covers.select(any(), eq(f.actor))).thenReturn(f.cover);
            when(covers.permits(any(), eq(f.cover))).thenReturn(true);
            when(f.media.isUploadedUrl(f.cover, false)).thenReturn(true);
            var research = new Research("无人机云台更新与兼容范围", "TECHNOLOGY", f.now.minusDays(1).withNano(0), f.facts,
                    new Hit("厂商产品说明", "https://www.example.org/guide"),
                    new Hit("技术参考手册", "https://example.com/spec"), "web-search", false);
            when(f.cloud.ready()).thenReturn(true);
            when(f.cloud.research(anyString())).thenReturn(Optional.of(research));
            when(f.cloud.compose(f.facts)).thenReturn(f.draft);
            when(f.cloud.reviewFinal(any())).thenReturn(new Check(true, "review-final"));
            var session = SelectionPublicationPostgresTest.mappers(source);
            news = session.getMapper(ContentNewsMapper.class);
            ops = new ContentOpsService(session.getMapper(ContentOpsMapper.class), session.getMapper(ContentMapper.class),
                    news, org -> Optional.empty(), city -> Optional.empty(), (type, id) -> false);
            restart(publish);
            assertions.run();
        });
    }
}
