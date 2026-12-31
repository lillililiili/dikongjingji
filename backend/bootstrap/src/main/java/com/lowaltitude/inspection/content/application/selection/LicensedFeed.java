package com.lowaltitude.inspection.content.application.selection;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.common.OpsText;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/** 只请求部署时绑定的签约 JSON 地址。转载与原图逐项核验，网页和检索结果均不能指定抓取地址。 */
@Component
@ConditionalOnProperty(prefix="spring.datasource", name="url")
class LicensedFeed {
    private static final Logger LOG = LoggerFactory.getLogger(LicensedFeed.class);
    static final int MAX_BYTES = 512 * 1024;
    private final SelectionDesk desk;
    private final String configuration;
    private final ObjectMapper mapper;
    private final LicensedImage images;

    LicensedFeed(SelectionDesk desk, @Value("${content.ai.feeds:}") String configuration, ObjectMapper mapper) {
        this.desk = desk;
        this.configuration = configuration;
        this.mapper = mapper;
        this.images = new LicensedImage(desk.media());
    }

    record Binding(String domain, UUID registeredBy, boolean allowReprint, boolean allowOriginalImage) {}
    record Endpoint(UUID sourceId, URI uri, String cover) {}
    record Lead(String topic, boolean publishAllowed) {}

    private Binding binding(UUID id) {
        return desk.database().sql("""
                SELECT domain,registered_by,allow_reprint,allow_original_image FROM content_news_source
                WHERE id=? AND revoked_at IS NULL AND expires_at>?
                """).params(id,desk.now()).query(Binding.class).optional().filter(b -> desk.authorized(b.registeredBy))
                .orElseThrow(SelectionDesk::conflict);
    }

    Endpoint endpoint(String record) {
        String[] fields = record.strip().split("\\|", -1);
        if (fields.length < 2 || fields.length > 3) throw new IllegalArgumentException("feed");
        UUID id = UUID.fromString(fields[0]);
        String url = NewsSelectionPolicy.link(fields[1], binding(id).domain);
        String cover = fields.length == 3 && !fields[2].isBlank() ? fields[2] : null;
        if (cover != null && !images.platform(cover)) throw new IllegalArgumentException("cover");
        return new Endpoint(id, URI.create(url), cover);
    }

    void pull() {
        if (configuration.isBlank()) return;
        try (HttpClient client = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
                .connectTimeout(Duration.ofSeconds(4)).build()) {
            for (var record : configuration.split(";")) {
                try {
                    var feed = endpoint(record);
                    HttpRequest request = HttpRequest.newBuilder(feed.uri).timeout(Duration.ofSeconds(12))
                            .header("Accept","application/json").GET().build();
                    var response = client.send(request, info -> {
                        var length = info.headers().firstValueAsLong("Content-Length").orElse(-1);
                        var type = info.headers().firstValue("Content-Type").orElse("").split(";")[0].strip();
                        if (info.statusCode()!=200 || length<2 || length>MAX_BYTES || !type.equalsIgnoreCase("application/json")
                                || info.headers().firstValue("Transfer-Encoding").isPresent()
                                || info.headers().firstValue("Content-Encoding").isPresent()) {
                            throw new IllegalArgumentException("unsupported feed");
                        }
                        return HttpResponse.BodySubscribers.ofByteArray();
                    });
                    String body = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(response.body())).toString();
                    accept(feed.sourceId, feed.cover, body);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    return;
                } catch (RuntimeException | IOException failure) {
                    LOG.warn("授权供稿读取失败，未接收该批次，{}",failure.getClass().getSimpleName());
                }
            }
        }
    }

    void accept(UUID id, String cover, String body) {
        if (body == null || body.length() > MAX_BYTES || body.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES
                || cover != null && !images.platform(cover)) throw new IllegalArgumentException("feed");
        // 拉取期间可能过期或撤权。重新读取许可，最终写入仍交由 submit 锁定及核对。
        var source = binding(id);
        try {
            var entries = mapper.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                    .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY).readTree(body);
            if (entries==null || !entries.isArray() || entries.size()>50) throw new IllegalArgumentException("feed");
            for (var item : entries) {
                try {
                    acceptItem(id, source, cover, item);
                } catch (DateTimeException | IllegalArgumentException | OpsException rejected) {
                    LOG.info("授权供稿未匹配合格原件，来源 {}",id);
                }
            }
        } catch (IOException malformed) {
            throw new IllegalArgumentException("feed");
        }
    }

    private void acceptItem(UUID id, Binding source, String fallback, JsonNode item) {
        var url = NewsSelectionPolicy.link(item.path("url").textValue(), source.domain);
        String author = credit(source.allowReprint, item.path("reprintAuthorized"), item.path("originalAuthor"));
        String photo = credit(source.allowOriginalImage, item.path("imageAuthorized"), item.path("imageCredit"));
        var title = OpsText.required(item.path("title").textValue(), author != null ? 60 : 120, "title");
        var date = OffsetDateTime.parse(item.path("publishedAt").asText(""));
        String body = item.path("content").textValue();
        String category = item.path("category").textValue();
        // 在任何图片转存之前排除失效、重复及不合规格的原件。
        if (date.isBefore(desk.now().minusDays(NewsSelectionPolicy.LOOKBACK_DAYS)) || date.isAfter(desk.now())
                || !("TECHNOLOGY".equals(category) || "NEW_PRODUCT".equals(category))
                || body == null || body.length() > 6000 || body.strip().length() < (author == null ? 150 : 1)) return;
        // WEB 仅提供匹配线索，始终另建 LICENSED 记录。不得用它绕过已处理供稿的 URL 或标题去重。
        var lead = desk.database().sql("""
                SELECT lead.topic,lead.publish_allowed FROM content_news_selection lead
                WHERE ((lead.mode='LICENSED' AND lead.source_id=? AND lead.url=? AND lead.state='FOUND')
                   OR (lead.mode='WEB' AND lead.state='READY' AND NOT lead.recheck_required
                       AND (lead.url=? OR lead.secondary_url=?)))
                  AND NOT EXISTS (SELECT 1 FROM content_news_selection other
                    WHERE other.mode='LICENSED' AND other.id<>lead.id AND (other.url=? OR other.title_key=?))
                ORDER BY (lead.mode='LICENSED') DESC, lead.created_at, lead.id LIMIT 1
                """).params(id, url, url, url, url, SelectionDesk.key(title)).query(Lead.class).optional();
        if (lead.isEmpty()) return;
        String original = photo == null ? null : images.original(item, source.domain, source.registeredBy);
        // 明确交付的原图损坏时不能当作无图供稿。另有核权专用图时仍须送图审。
        if (photo != null && original == null && fallback == null
                && (item.hasNonNull("imageUrl") || item.hasNonNull("imageBase64"))) return;
        desk.submit(source.registeredBy, new SelectionDesk.Material(id, Topic.valueOf(lead.get().topic), title, url,
                date, body, original == null ? fallback : original, category, true,
                author != null, original != null, author, original == null ? null : photo), lead.get().publishAllowed);
    }

    private static String credit(boolean allowed, JsonNode flag, JsonNode name) {
        if (!allowed || !flag.isBoolean() || !flag.booleanValue() || !name.isTextual()) return null;
        try {
            var value = OpsText.required(name.textValue(), 60, "credit");
            return NewsSelectionPolicy.allowed(value) ? value : null;
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }
}
