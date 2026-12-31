package com.lowaltitude.inspection.content.application.selection;

import static com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic.DRONE;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.LoopbackImageReview;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.LoopbackImageReview.Scenario;
import com.lowaltitude.inspection.content.application.NewsIntelligence;
import com.lowaltitude.inspection.content.application.ops.ContentOpsService;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentNewsMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentOpsMapper;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.media.LocalOpsMediaStore;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.util.Base64;
import java.util.Optional;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

/** 仅在本机验收库的临时 schema 内使用合成稿件，事务结束时回滚。 */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL",
        matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class SelectionImagePublicationPostgresTest {
    private static final String TITLE = "无人机相机的照片分类功能";
    private static final String BODY = "相机预览页支持按拍摄日期整理照片，方便区分不同批次的影像。";

    @TempDir Path directory;

    @ParameterizedTest
    @EnumSource(Scenario.class)
    void uploadedImageIsReviewedWithTheArticleBeforePublication(Scenario scenario) throws IOException {
        UUID actor = UUID.randomUUID();
        var media = new OpsMediaService(new LocalOpsMediaStore(directory, "https://assets.example.org"));
        var image = new BufferedImage(64, 64, BufferedImage.TYPE_INT_RGB);
        image.setRGB(12, 24, 0x1a70f6);
        var bytes = new ByteArrayOutputStream();
        assertThat(ImageIO.write(image, "png", bytes)).isTrue();
        var upload = media.upload(bytes.toByteArray(), new OpsActor(actor, "测试运营"));
        var stored = directory.resolve("ops-media").resolve(upload.fileName());
        assertThat(Files.readAllBytes(stored)).isEqualTo(bytes.toByteArray());

        var source = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var jdbc = new JdbcTemplate(source);
        var tx = new TransactionTemplate(new DataSourceTransactionManager(source));
        try (var endpoint = new LoopbackImageReview(scenario)) {
            tx.executeWithoutResult(status -> {
                status.setRollbackOnly();
                SelectionPublicationPostgresTest.isolate(jdbc);
                jdbc.update("INSERT INTO identity_user(id, login_name, display_name, password_hash) VALUES(?,?,?,?)",
                        actor, actor.toString(), "测试运营", "!");
                var operator = mock(WebSelection.class);
                when(operator.active(actor)).thenReturn(true);
                var desk = new SelectionDesk(JdbcClient.create(jdbc), media, Clock.systemUTC(),
                        Optional.of(endpoint.client(media)), actor.toString(), true, 1, operator);
                var session = SelectionPublicationPostgresTest.mappers(source);
                var reads = session.getMapper(ContentMapper.class);
                var news = session.getMapper(ContentNewsMapper.class);
                var ops = new ContentOpsService(session.getMapper(ContentOpsMapper.class), reads, news,
                        org -> Optional.empty(), city -> Optional.empty(), (type, id) -> false);
                var worker = new SelectionWorker(desk, ops, tx);

                // 已核权的原文无需编稿，整条路径只能发出一次终审请求。
                desk.register(actor, new SelectionDesk.Grant("技术资料", "device.example.org", "试点合同",
                        desk.now().plusDays(3), true, true, true));
                UUID grant = desk.list(actor, null, null, 1, 10).sources().getFirst().id();
                desk.submit(actor, new SelectionDesk.Material(grant, DRONE, TITLE, "https://device.example.org/album",
                        desk.now().minusDays(12), BODY, upload.url(), "TECHNOLOGY", true,
                        true, true, "设备团队", "图片作者"));
                if (scenario == Scenario.MISSING_FILE) assertDoesNotThrow(() -> Files.delete(stored));
                assertThat(news.count("370500", desk.now(), "TECHNOLOGY")).isZero();
                assertThat(worker.processOne()).isTrue();
                assertThat(worker.processOne()).isFalse();
                var records = desk.list(actor, null, null, 1, 10).items();
                assertThat(records).hasSize(1);
                var record = records.getFirst();
                assertThat(record.coverKind()).isEqualTo("ORIGINAL");
                if (scenario != Scenario.PASS) {
                    assertThat(record.status()).isEqualTo("BLOCKED");
                    assertThat(record.reason()).contains("终稿审核未通过");
                    assertThat(record.articleId()).isNull();
                    assertThat(jdbc.queryForObject("SELECT count(*) FROM content_article", Long.class)).isZero();
                    return;
                }

                assertThat(record.status()).isEqualTo("PUBLISHED");
                var article = reads.findArticle(record.articleId(), "370100", desk.now());
                assertThat(article.title()).isEqualTo(TITLE);
                assertThat(article.coverUrl()).isEqualTo(upload.url());
                assertThat(reads.findBlocks(article.id())).extracting(ContentMapper.BlockRow::text)
                        .contains("授权转载 · 原作者 设备团队", "原图来源 图片作者", BODY);
                assertThat(news.inCategory("370500", desk.now(), "TECHNOLOGY", 10, 0))
                        .extracting(ContentMapper.ArticleRow::id).containsExactly(article.id());
                assertThat(jdbc.queryForObject("""
                        SELECT verification_id = 'offline-review-1' AND moderation_id = verification_id
                           AND recheck_id IS NULL AND model = ? AND cover_url = ?
                        FROM content_news_selection WHERE article_id = ?
                        """, Boolean.class, NewsIntelligence.REVIEW_MODEL, upload.url(), article.id())).isTrue();
                desk.revoke(actor, grant);
                assertThat(reads.findArticle(article.id(), "370100", desk.now())).isNull();
            });

            assertThat(endpoint.requests()).isEqualTo(scenario == Scenario.MISSING_FILE ? 0 : 1);
            if (scenario == Scenario.MISSING_FILE) return;
            var sent = endpoint.sent();
            assertThat(sent.at("/parameters/enable_search").asText()).isEqualTo("false");
            assertThat(sent.toString()).doesNotContain(upload.url(), upload.fileName());
            var content = sent.at("/input/messages/1/content");
            assertThat(content.size()).isEqualTo(2);
            assertThat(content.at("/0/image").textValue()).isEqualTo("data:image/png;base64,"
                    + Base64.getEncoder().encodeToString(bytes.toByteArray()));
            var text = new ObjectMapper().readTree(content.at("/1/text").textValue());
            assertThat(text.path("title").textValue()).isEqualTo(TITLE);
            assertThat(text.path("body").textValue()).isEqualTo(BODY);
            assertThat(text.path("originalAuthor").textValue()).isEqualTo("设备团队");
            assertThat(text.path("imageCredit").textValue()).isEqualTo("图片作者");
        }
    }
}
