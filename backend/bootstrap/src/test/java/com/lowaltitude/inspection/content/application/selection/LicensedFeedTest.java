package com.lowaltitude.inspection.content.application.selection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic;
import com.lowaltitude.inspection.content.application.selection.LicensedFeed.Binding;
import com.lowaltitude.inspection.content.application.selection.LicensedFeed.Lead;
import com.lowaltitude.inspection.content.application.selection.SelectionDesk.Material;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import com.lowaltitude.inspection.ops.media.OpsMediaService.OpsMediaKind;
import com.lowaltitude.inspection.ops.media.OpsMediaService.OpsMediaView;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.simple.JdbcClient;

class LicensedFeedTest {
    private static final String HOST = "device.example.org";
    private static final String URL = "https://" + HOST + "/guide";
    private static final String TITLE = "无人机云台技术说明";
    private static final String COVER = "https://media.example.org/ops-media/" + UUID.randomUUID() + ".jpg";
    private static final String PHOTO = "https://media.example.org/ops-media/" + UUID.randomUUID() + ".png";
    private final UUID actor = UUID.randomUUID();
    private final UUID id = UUID.randomUUID();
    private final OffsetDateTime now = OffsetDateTime.now();
    private final JdbcClient db = mock(JdbcClient.class, RETURNS_DEEP_STUBS);
    private final SelectionDesk desk = mock(SelectionDesk.class);
    private final OpsMediaService media = mock(OpsMediaService.class);
    private final ObjectMapper mapper = new ObjectMapper();
    private LicensedFeed feed;

    @BeforeEach
    void setup() {
        when(desk.database()).thenReturn(db);
        when(desk.media()).thenReturn(media);
        when(desk.now()).thenReturn(now);
        when(desk.authorized(actor)).thenReturn(true);
        when(media.isUploadedUrl(COVER, false)).thenReturn(true);
        when(media.isUploadedUrl(PHOTO, false)).thenReturn(true);
        grant(true, true);
        match(Optional.of("DRONE"));
        feed = new LicensedFeed(desk, "", mapper);
    }

    private void grant(boolean text, boolean picture) {
        when(db.sql(contains("FROM content_news_source")).params(id, now).query(Binding.class).optional())
                .thenReturn(Optional.of(new Binding(HOST, actor, text, picture)));
    }

    private void match(Optional<String> topic) {
        when(db.sql(contains("FROM content_news_selection"))
                .params(id, URL, URL, URL, URL, SelectionDesk.key(TITLE)).query(Lead.class).optional())
                .thenReturn(topic.map(value -> new Lead(value, true)));
    }

    private ObjectNode article() {
        return mapper.createObjectNode().put("title", TITLE).put("url", URL).put("category", "TECHNOLOGY")
                .put("publishedAt", now.minusDays(1).toString()).put("content", "无人机云台技术说明。".repeat(20));
    }

    private ObjectNode withCredits() {
        return article().put("reprintAuthorized", true).put("originalAuthor", "原作者甲")
                .put("imageAuthorized", true).put("imageCredit", "摄影乙").put("imageUrl", PHOTO);
    }

    private Material accepted(ObjectNode article, String fallback) {
        clearInvocations(desk);
        feed.accept(id, fallback, "[" + article + "]");
        var saved = ArgumentCaptor.forClass(Material.class);
        verify(desk).submit(eq(actor), saved.capture(), eq(true));
        return saved.getValue();
    }

    @Test
    void acceptsBothConfigurationFormsOnlyWithAuthorizedHostAndPlatformFallback() {
        String record = id + "|https://" + HOST + "/signed.json";
        assertThat(feed.endpoint(record + "|" + COVER).cover()).isEqualTo(COVER);
        assertThat(feed.endpoint(record).cover()).isNull();
        assertThat(feed.endpoint(record + "|").cover()).isNull();
        for (String invalid : List.of(id.toString(), record + "||", record + "|" + URL,
                record.replace(HOST, "sub." + HOST), record.replace("https:", "http:"),
                record.replace(HOST, HOST + "@other.example.org"), record + "#ignored")) {
            assertThatThrownBy(() -> feed.endpoint(invalid)).isInstanceOf(IllegalArgumentException.class);
        }
        when(desk.authorized(actor)).thenReturn(false);
        assertThatThrownBy(() -> feed.endpoint(record)).isInstanceOf(OpsException.class);
        assertThatThrownBy(() -> feed.accept(id, null, "[]")).isInstanceOf(OpsException.class);
    }

    @Test
    void oldSourcesAndOldJsonGrantNeitherNewRight() {
        grant(false, false);
        var old = accepted(withCredits().put("allowReprint", true).put("allowOriginalImage", true), COVER);
        assertThat(old).isEqualTo(new Material(id, Topic.DRONE, TITLE, URL, now.minusDays(1),
                article().get("content").textValue(), COVER, "TECHNOLOGY", true));
        grant(true, true);
        assertThat(accepted(article(), COVER)).isEqualTo(old);
        assertThat(accepted(article().put("coverUrl", PHOTO), null).coverUrl()).isNull();
    }

    @Test
    void takesOnlyTheIntersectionOfIndependentSourceAndItemRights() {
        grant(true, false);
        var text = accepted(withCredits().put("content", "短文"), null);
        assertThat(text.reprintAuthorized()).isTrue();
        assertThat(text.originalAuthor()).isEqualTo("原作者甲");
        assertThat(text.imageAuthorized()).isFalse();
        assertThat(text.imageCredit()).isNull();
        assertThat(text.coverUrl()).isNull();
        grant(false, true);
        var photo = accepted(withCredits(), COVER);
        assertThat(photo.reprintAuthorized()).isFalse();
        assertThat(photo.originalAuthor()).isNull();
        assertThat(photo.imageAuthorized()).isTrue();
        assertThat(photo.imageCredit()).isEqualTo("摄影乙");
        assertThat(photo.coverUrl()).isEqualTo(PHOTO);
        grant(true, true);
        var both = accepted(withCredits(), COVER);
        assertThat(both.reprintAuthorized()).isTrue();
        assertThat(both.imageAuthorized()).isTrue();
        verify(media, never()).upload(any(), any());
    }

    @Test
    void neverCoercesRightsOrTrustsMissingAndUnsafeCredits() {
        for (var invalid : List.of(withCredits().put("reprintAuthorized", "true").put("imageAuthorized", 1),
                withCredits().putNull("originalAuthor").putNull("imageCredit"),
                withCredits().put("reprintAuthorized", false).put("imageAuthorized", false),
                withCredits().put("originalAuthor", "甲".repeat(61)).put("imageCredit", "https://unsafe.example"),
                withCredits().put("originalAuthor", "甲\n乙").put("imageCredit", " "))) {
            var saved = accepted(invalid, COVER);
            assertThat(saved.reprintAuthorized()).isFalse();
            assertThat(saved.imageAuthorized()).isFalse();
            assertThat(saved.originalAuthor()).isNull();
            assertThat(saved.imageCredit()).isNull();
            assertThat(saved.coverUrl()).isEqualTo(COVER);
        }
        var missing = accepted(withCredits().putNull("imageUrl"), null);
        assertThat(missing.reprintAuthorized()).isTrue();
        assertThat(missing.imageAuthorized()).isFalse();
        assertThat(missing.coverUrl()).isNull();
    }

    @Test void acceptsLicensedSupplyThroughTheThirtiethDay() {
        var material = accepted(article().put("publishedAt", now.minusDays(30).toString()), COVER);
        assertThat(material.publishedAt()).isEqualTo(now.minusDays(30));
    }

    @Test
    void skipsUnmatchedUnusableStaleAndAmbiguousInputsBeforeUpload() {
        var item = withCredits().put("imageBase64", "test").putNull("imageUrl");
        for (var invalid : List.of(item.deepCopy().put("url", "https://other.example.org/news"),
                item.deepCopy().put("publishedAt", now.minusDays(31).toString()),
                item.deepCopy().put("publishedAt", now.plusSeconds(1).toString()),
                item.deepCopy().put("category", "POLICY"), item.deepCopy().put("content", ""))) {
            feed.accept(id, null, "[" + invalid + "]");
        }
        match(Optional.empty());
        feed.accept(id, null, "[" + item + "]");
        for (String malformed : List.of("[{\"imageAuthorized\":false,\"imageAuthorized\":true}]",
                "[] []", "{}", "[" + "null,".repeat(50) + "null]", "中".repeat(180_000))) {
            assertThatThrownBy(() -> feed.accept(id, null, malformed)).isInstanceOf(IllegalArgumentException.class);
        }
        verify(desk, never()).submit(any(), any(), anyBoolean());
        verify(media, never()).upload(any(), any());
    }

    private static String image(String type, int width) throws IOException {
        var input = new BufferedImage(width, 12, BufferedImage.TYPE_INT_RGB);
        input.setRGB(0, 0, 0xffaf6040);
        var output = new ByteArrayOutputStream();
        assertThat(ImageIO.write(input, type, output)).isTrue();
        return Base64.getEncoder().encodeToString(output.toByteArray());
    }

    @Test
    void acceptsOnlyDecodedInlineImagesAndRechecksTheStoredAddress() throws IOException {
        when(media.upload(any(), any())).thenReturn(new OpsMediaView(PHOTO, "photo.png", OpsMediaKind.IMAGE,
                "image/png", 100), new OpsMediaView(URL, "photo.png", OpsMediaKind.IMAGE, "image/png", 100));
        var item = withCredits().put("imageUrl", URL + ".png").put("imageBase64", image("png", 24));
        var saved = accepted(item, COVER);
        assertThat(saved.imageAuthorized()).isTrue();
        assertThat(saved.coverUrl()).isEqualTo(PHOTO);
        var bytes = ArgumentCaptor.forClass(byte[].class);
        verify(media).upload(bytes.capture(), eq(new OpsActor(actor, "授权供稿原图")));
        var output = ImageIO.read(new ByteArrayInputStream(bytes.getValue()));
        assertThat(output.getWidth()).isEqualTo(24);
        assertThat(output.getRGB(0, 0)).isEqualTo(0xffaf6040);
        var failed = accepted(item.putNull("imageUrl").put("imageBase64", image("jpg", 20)), COVER);
        assertThat(failed.imageAuthorized()).isFalse();
        assertThat(failed.coverUrl()).isEqualTo(COVER);
        verify(media, times(2)).upload(any(), any());
    }

    @Test
    void brokenAuthorizedAttachmentWithoutFallbackCannotBecomeTextOnly() {
        grant(true, true);
        var item = withCredits().putNull("imageUrl").put("imageBase64", "not!base64");
        feed.accept(id, null, "[" + item + "]");
        verify(desk, never()).submit(any(), any(), anyBoolean());
    }

    @Test
    void neverFetchesExternalOrUsesUnlicensedOverlargeAndMalformedImages() throws IOException {
        var item = withCredits().putNull("imageUrl").put("imageBase64", image("png", 8));
        grant(true, false);
        assertThat(accepted(item, null).coverUrl()).isNull();
        grant(true, true);
        for (var bad : List.of(item.deepCopy().put("imageUrl", "https://other.example.org/img.png"),
                item.deepCopy().put("imageUrl", "http://127.0.0.1/img.png"),
                item.deepCopy().put("imageUrl", "https://sub." + HOST + "/img.png"),
                item.deepCopy().put("imageUrl", URL + ".png").putNull("imageBase64"),
                item.deepCopy().put("imageBase64", image("gif", 8)),
                item.deepCopy().put("imageBase64", image("png", 4097)),
                item.deepCopy().put("imageBase64", "not!base64"),
                item.deepCopy().put("imageBase64", "PGh0bWw+"))) {
            var saved = accepted(bad, COVER);
            assertThat(saved.imageAuthorized()).isFalse();
            assertThat(saved.coverUrl()).isEqualTo(COVER);
        }
        verify(media, never()).upload(any(), any());
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL",
            matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
    void supplementsOnlyExactReadyWebLeadsAndNeverReplacesAnExistingDraft() {
        var fixture = new SelectionPostgresTest();
        fixture.setup();
        var jdbc = fixture.db;
        var licensed = new LicensedFeed(fixture.desk, "", mapper);
        fixture.tx.executeWithoutResult(status -> {
            status.setRollbackOnly();
            String domain = "feed-" + id + ".example.org";
            fixture.desk.register(fixture.actor, new SelectionDesk.Grant("技术图库", domain,
                    "测试供稿合同", now.plusDays(1), true, true, true));
            UUID source = jdbc.sql("SELECT id FROM content_news_source WHERE domain=?").param(domain)
                    .query(UUID.class).single();
            String origin = "https://" + domain + "/manual/";
            for (int i = 0; i < 5; i++) {
                String link = origin + i;
                String other = "https://other.example.org/" + id + "/" + i;
                jdbc.sql("""
                        INSERT INTO content_news_selection
                        (id,mode,topic,title,title_key,url,secondary_url,primary_title,secondary_title,
                         original_at,created_at,category,evidence,web_actor,research_id,state,recheck_required)
                        VALUES (?,'WEB','DRONE','检索题目',?,?,?,'主引用','次引用',?,?,'TECHNOLOGY',?,?,?,?,?)
                        """).params(UUID.randomUUID(), id + "-" + i, i == 1 ? other : link, i == 1 ? link : other,
                        now.minusDays(1), now, fixture.facts, fixture.actor, id.toString(),
                        i == 2 ? "BLOCKED" : i == 3 ? "PROCESSING" : "READY", i == 4).update();
                var item = withCredits().putNull("imageUrl").put("title", "技术文档" + id + i).put("content", "原件" + i);
                licensed.accept(source, null, "[" + item.put("url", link + "?id=other") + "]");
                licensed.accept(source, null, "[" + item.put("url", link) + "]");
                licensed.accept(source, null, "[" + item.put("content", "替换后的正文") + "]");
            }
            assertThat(jdbc.sql("""
                    SELECT evidence FROM content_news_selection WHERE mode='LICENSED' AND source_id=?
                    ORDER BY url
                    """).param(source).query(String.class).list()).containsExactly("原件0", "原件1");
            assertThat(jdbc.sql("""
                    SELECT count(*) FROM content_news_selection WHERE mode='LICENSED' AND source_id=?
                    AND reprint_authorized AND NOT image_authorized AND original_author='原作者甲'
                    AND cover_url IS NULL AND state='READY'
                    """).param(source).query(Integer.class).single()).isEqualTo(2);
            assertThat(jdbc.sql("""
                    SELECT state FROM content_news_selection WHERE mode='WEB' AND research_id=? AND evidence=?
                    ORDER BY title_key
                    """).params(id.toString(), fixture.facts).query(String.class).list())
                    .containsExactly("READY", "READY", "BLOCKED", "PROCESSING", "READY");
        });
    }
}
