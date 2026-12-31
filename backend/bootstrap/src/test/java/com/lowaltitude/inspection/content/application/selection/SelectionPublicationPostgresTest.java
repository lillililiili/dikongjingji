package com.lowaltitude.inspection.content.application.selection;

import static com.lowaltitude.inspection.content.application.selection.SelectionDesk.Status.PUBLISHED;
import static com.lowaltitude.inspection.content.application.selection.SelectionDesk.Status.WITHDRAWN;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

import com.lowaltitude.inspection.content.application.NewsIntelligence.Check;
import com.lowaltitude.inspection.content.application.ops.ContentOpsService;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentNewsMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentOpsMapper;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.mybatis.spring.transaction.SpringManagedTransactionFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

/** 在空的事务内 schema 运行选稿任务。只替代模型、机审和媒体存储，发布及客户端读取均走实际映射。 */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL",
        matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class SelectionPublicationPostgresTest {
    @Test
    void licensedArticleIsPublishedByOpsThenRevocationRemovesItFromPublicDetailAndCategory() {
        var source = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var jdbc = new JdbcTemplate(source);
        var tx = new TransactionTemplate(new DataSourceTransactionManager(source));
        tx.executeWithoutResult(status -> {
            status.setRollbackOnly();
            isolate(jdbc);
            var example = new SelectionPostgresTest();
            example.actor = UUID.randomUUID();
            jdbc.update("INSERT INTO identity_user(id, login_name, display_name, password_hash) VALUES(?,?,?,?)",
                    example.actor, example.actor.toString(), "试点核权人", "!");
            when(example.media.isUploadedUrl(example.cover, false)).thenReturn(true);
            when(example.cloud.ready()).thenReturn(true);
            when(example.cloud.compose(example.facts)).thenReturn(example.draft);
            when(example.cloud.reviewFinal(org.mockito.ArgumentMatchers.any())).thenReturn(new Check(true, "review-final"));
            var desk = new SelectionDesk(JdbcClient.create(jdbc), example.media, example.clock,
                    Optional.of(example.cloud), example.actor.toString(), true, 1, example.activeOperator());
            example.desk = desk;
            var session = mappers(source);
            var reads = session.getMapper(ContentMapper.class);
            var news = session.getMapper(ContentNewsMapper.class);
            var ops = new ContentOpsService(session.getMapper(ContentOpsMapper.class), reads, news,
                    org -> Optional.empty(), city -> Optional.empty(), (type, id) -> false);
            var worker = new SelectionWorker(desk, ops, tx);
            UUID grant = example.source();
            desk.submit(example.actor, example.original(grant));
            assertThat(news.count("370500", desk.now(), "TECHNOLOGY")).isZero();
            assertThat(worker.processOne()).isTrue();
            assertThat(worker.processOne()).isFalse();

            var published = desk.list(example.actor, null, PUBLISHED, 1, 10).items();
            assertThat(published).hasSize(1);
            UUID article = published.getFirst().articleId();
            OffsetDateTime now = desk.now();
            assertThat(news.inCategory("370500", now, "TECHNOLOGY", 10, 0))
                    .extracting(ContentMapper.ArticleRow::id).containsExactly(article);
            var detail = reads.findArticle(article, "370100", now);
            assertThat(detail.title()).isEqualTo(example.draft.title());
            assertThat(detail.coverUrl()).isEqualTo(example.cover);
            assertThat(detail.newsSource()).contains("技术资料", "AI");
            assertThat(detail.sponsored()).isFalse();
            assertThat(reads.findBlocks(article)).extracting(ContentMapper.BlockRow::text)
                    .containsExactly("摘要由 AI 生成", example.draft.body(),
                            "原文日期 " + example.now.minusDays(1).atZoneSameInstant(SelectionWorker.BEIJING).toLocalDate()
                                    + " · 技术资料", example.url);
            assertThat(reads.findRefs(article)).isEmpty();
            assertThat(news.settings(article).expiresAt().toInstant())
                    .isEqualTo(desk.lock(grant).expiresAt().toInstant());
            var cutoff = desk.lock(grant).expiresAt();
            assertThat(reads.findArticle(article, "370100", cutoff)).isNull();
            assertThat(news.inCategory("370500", cutoff, "TECHNOLOGY", 10, 0)).isEmpty();

            desk.revoke(example.actor, grant);
            assertThat(desk.list(example.actor, null, WITHDRAWN, 1, 10).items())
                    .extracting(SelectionDesk.Item::articleId).containsExactly(article);
            assertThat(reads.findArticle(article, "370100", desk.now())).isNull();
            assertThat(news.inCategory("370500", desk.now(), "TECHNOLOGY", 10, 0)).isEmpty();
            assertThat(jdbc.queryForObject("SELECT status FROM content_article WHERE id=?", String.class, article))
                    .isEqualTo("OFFLINE");
            assertThat(jdbc.queryForList("SELECT action FROM content_ops_change WHERE subject_id=?",
                    String.class, article)).containsExactlyInAnyOrder("CREATE", "PUBLISH", "OFFLINE");

            // 撤权不能退回当日名额。另一来源也受同一日总量约束。
            desk.register(example.actor, new SelectionDesk.Grant(
                    "另一家机构", "second.example.org", "另份合同", now.plusDays(1), true));
            var second = desk.list(example.actor, null, null, 1, 10).sources().stream()
                    .filter(item -> item.domain().equals("second.example.org")).findFirst().orElseThrow();
            desk.submit(example.actor, new SelectionDesk.Material(second.id(), example.original(grant).topic(),
                    "相机与云台设备操作说明", "https://second.example.org/news", now.minusHours(1),
                    example.facts, example.cover, "TECHNOLOGY", true));
            assertThat(worker.processOne()).isTrue();
            var blocked = desk.list(example.actor, null, SelectionDesk.Status.BLOCKED, 1, 10).items();
            assertThat(blocked).singleElement().satisfies(item -> {
                assertThat(item.reason()).contains("当日自动发布上限");
                assertThat(item.articleId()).isNull();
            });
        });
    }

    static SqlSessionTemplate mappers(DataSource source) {
        var config = new Configuration(new Environment("selection", new SpringManagedTransactionFactory(), source));
        config.setMapUnderscoreToCamelCase(true);
        // SelectionDesk 使用 JDBC 直接撤权，不能让同一事务中的 MyBatis 一级缓存遮住这次变更。
        config.setLocalCacheScope(LocalCacheScope.STATEMENT);
        config.addMapper(ContentMapper.class);
        config.addMapper(ContentNewsMapper.class);
        config.addMapper(ContentOpsMapper.class);
        return new SqlSessionTemplate(new SqlSessionFactoryBuilder().build(config));
    }

    static void isolate(JdbcTemplate jdbc) {
        assertThat(jdbc.queryForObject("SELECT current_database()", String.class)).startsWith("inspection_e2e_");
        String schema = "publication_" + UUID.randomUUID().toString().replace("-", "");
        jdbc.execute("CREATE SCHEMA " + schema);
        jdbc.execute("SET LOCAL search_path TO " + schema);
        for (String table : List.of("identity_user", "identity_organization", "content_user_profile",
                "content_article", "content_article_block", "content_article_block_item", "content_article_ref",
                "content_ops_change", "content_video_like", "content_knowledge_like", "content_news_source",
                "content_news_selection", "content_news_query")) {
            jdbc.execute("CREATE TABLE " + table + " (LIKE public." + table + " INCLUDING ALL)");
        }
        // 从已迁移库取运营视图定义，只让它访问本次建的空表。
        String view = jdbc.queryForObject("SELECT pg_get_viewdef('public.content_ops_article'::regclass)", String.class);
        assertThat(view).contains("public.content_article");
        jdbc.execute("CREATE VIEW content_ops_article AS " + view.replace("public.content_article", "content_article"));
    }
}
