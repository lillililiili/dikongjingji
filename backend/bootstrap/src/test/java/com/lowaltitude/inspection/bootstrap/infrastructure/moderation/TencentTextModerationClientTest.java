package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.function.Predicate;
import java.util.regex.Matcher;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.FakeTencentCloudServer;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.TencentCloudApiClient;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.TencentCloudException;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.TencentCloudSigner;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

/** 腾讯云文本审核：请求体（Content 是 Base64）、TC3 签名头、Block / Review / Pass 的判断、失败降级到词表、配置缺项不启动。 */
class TencentTextModerationClientTest {

    private static final TencentCloudSigner.Credentials CREDENTIALS =
            new TencentCloudSigner.Credentials("AKIDmoderation000001", "moderation-secret");
    private static final String TEXT = "热成像能看清人吗";
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final Predicate<String> wordList = text -> text != null && text.contains("加微信");

    private static TencentModerationProperties properties(String bizType, Boolean reviewAsBlock) {
        return new TencentModerationProperties("AKIDmoderation000001", "moderation-secret", null, bizType,
                reviewAsBlock);
    }

    private TencentTextModerationClient client(FakeTencentCloudServer server, String bizType) {
        return TencentTextModerationClient.create(properties(bizType, true), server.endpoint(), objectMapper,
                Clock.systemUTC());
    }

    private static String suggestion(String value) {
        return "{\"Response\":{\"Suggestion\":\"" + value + "\",\"Label\":\"Ad\",\"RequestId\":\"r-1\"}}";
    }

    @Test
    void theRequestCarriesTheTextAsBase64AndIsSignedWithTc3() throws Exception {
        try (FakeTencentCloudServer server = new FakeTencentCloudServer(CREDENTIALS)) {
            server.respond(200, suggestion("Pass"));
            assertThat(client(server, "live_comment").moderate(TEXT))
                    .isEqualTo(TencentTextModerationClient.Suggestion.PASS);

            FakeTencentCloudServer.Received request = server.requests().get(0);
            assertThat(request.signatureValid()).isTrue();
            JsonNode body = objectMapper.readTree(request.body());
            assertThat(body.path("Content").asText())
                    .isEqualTo(Base64.getEncoder().encodeToString(TEXT.getBytes(StandardCharsets.UTF_8)));
            assertThat(new String(Base64.getDecoder().decode(body.path("Content").asText()), StandardCharsets.UTF_8))
                    .isEqualTo(TEXT);
            assertThat(body.path("BizType").asText()).isEqualTo("live_comment");
            assertThat(request.body()).doesNotContain(TEXT);

            Matcher authorization = FakeTencentCloudServer.AUTHORIZATION.matcher(request.headers().get("authorization"));
            assertThat(authorization.matches()).isTrue();
            assertThat(authorization.group(1)).isEqualTo("AKIDmoderation000001");
            assertThat(authorization.group(3)).isEqualTo("tms");
            assertThat(request.headers().get("authorization")).startsWith("TC3-HMAC-SHA256 Credential=")
                    .contains("SignedHeaders=content-type;host;x-tc-action", "Signature=")
                    .doesNotContain("moderation-secret");
            assertThat(request.headers()).containsEntry("x-tc-action", "TextModeration")
                    .containsEntry("x-tc-version", "2020-12-29").containsEntry("x-tc-region", "ap-guangzhou");

            // 没配 BizType 时不带这个字段。
            client(server, "").moderate(TEXT);
            assertThat(objectMapper.readTree(server.requests().get(1).body()).has("BizType")).isFalse();
        }
    }

    @Test
    void blockAndReviewAreBlockedPassGoesThroughAndReviewCanBeAllowed() throws Exception {
        try (FakeTencentCloudServer server = new FakeTencentCloudServer(CREDENTIALS)) {
            TencentTextModerationClient client = client(server, "");
            ModeratedTextFilter strict = new ModeratedTextFilter("live.comments.provider", wordList, client, true);
            ModeratedTextFilter lenient = new ModeratedTextFilter("live.comments.provider", wordList, client, false);

            server.respond(200, suggestion("Block"));
            assertThat(strict.test(TEXT)).isTrue();
            assertThat(lenient.test(TEXT)).isTrue();
            server.respond(200, suggestion("Review"));
            assertThat(strict.test(TEXT)).isTrue();
            assertThat(lenient.test(TEXT)).isFalse();
            server.respond(200, suggestion("Pass"));
            assertThat(strict.test(TEXT)).isFalse();

            // 词表先拦：拦下的不再送审核。
            int before = server.requests().size();
            assertThat(strict.test("加微信详聊")).isTrue();
            assertThat(server.requests()).hasSize(before);
            // 空文字不送审核。
            assertThat(strict.test("  ")).isFalse();
            assertThat(server.requests()).hasSize(before);
        }
    }

    @Test
    void aFailedCallFallsBackToTheWordListAndLogsOnlyTheLength() throws Exception {
        ListAppender<ILoggingEvent> logs = capture();
        try (FakeTencentCloudServer server = new FakeTencentCloudServer(CREDENTIALS)) {
            ModeratedTextFilter filter = new ModeratedTextFilter("content.comments.provider", wordList,
                    client(server, ""), true);

            server.respond(500, "{\"Response\":{\"Error\":{\"Code\":\"InternalError\"},\"RequestId\":\"r\"}}");
            assertThat(filter.test(TEXT)).isFalse();
            server.respond(503, "<html>unavailable</html>");
            assertThat(filter.test(TEXT)).isFalse();
            server.respond(200, "{\"Response\":{\"Suggestion\":\"Maybe\",\"RequestId\":\"r\"}}");
            assertThat(filter.test(TEXT)).isFalse();
            // 词表照样拦（词表命中时根本不调接口）。
            assertThat(filter.test("加微信")).isTrue();

            // 签名错：用另一把密钥签的请求被假服务端拒绝，也降级。
            TencentTextModerationClient wrongKey = TencentTextModerationClient.create(
                    new TencentModerationProperties("AKIDmoderation000001", "another-secret", null, null, null),
                    server.endpoint(), objectMapper, Clock.systemUTC());
            assertThatThrownBy(() -> wrongKey.moderate(TEXT)).isInstanceOfSatisfying(TencentCloudException.class,
                    failed -> assertThat(failed.code()).isEqualTo("AuthFailure.SignatureFailure"));
            assertThat(new ModeratedTextFilter("x", wordList, wrongKey, true).test(TEXT)).isFalse();

            // 超时（3 秒内没回）也降级。
            server.respond(200, suggestion("Block"));
            server.delay(1500);
            TencentCloudApiClient slowApi = new TencentCloudApiClient(new TencentCloudApiClient.Service(
                    server.endpoint(), "tms", "2020-12-29", "ap-guangzhou"), CREDENTIALS, objectMapper,
                    Clock.systemUTC(), TencentCloudApiClient.httpClient(Duration.ofSeconds(1)), Duration.ofMillis(300));
            assertThat(new ModeratedTextFilter("x", wordList, new TencentTextModerationClient(slowApi, ""), true)
                    .test(TEXT)).isFalse();
        }
        // 连不上也降级。
        TencentTextModerationClient unreachable = TencentTextModerationClient.create(properties("", true),
                URI.create("http://127.0.0.1:1"), objectMapper, Clock.systemUTC());
        assertThat(new ModeratedTextFilter("x", wordList, unreachable, true).test(TEXT)).isFalse();

        assertThat(logs.list).hasSizeGreaterThanOrEqualTo(6).allSatisfy(logged -> {
            assertThat(logged.getLevel()).isEqualTo(Level.WARN);
            assertThat(logged.getFormattedMessage()).contains("text length " + TEXT.length())
                    .doesNotContain(TEXT).doesNotContain("moderation-secret");
        });
    }

    @Test
    void choosingTencentWithoutSecretsFailsAndNoneKeepsTheWordList() {
        TencentModerationProperties empty = new TencentModerationProperties("", null, null, null, null);
        assertThatThrownBy(() -> ModeratedTextFilter.choose("live.comments.provider", "tencent", wordList, empty,
                objectMapper, Clock.systemUTC()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("live.comments.provider")
                .hasMessageContaining("PLATFORM_MODERATION_TENCENT_SECRET_ID")
                .hasMessageContaining("PLATFORM_MODERATION_TENCENT_SECRET_KEY");
        assertThatThrownBy(() -> ModeratedTextFilter.choose("content.comments.provider", "aliyun", wordList, empty,
                objectMapper, Clock.systemUTC())).isInstanceOf(IllegalStateException.class);
        assertThat(ModeratedTextFilter.choose("live.comments.provider", "none", wordList, empty, objectMapper,
                Clock.systemUTC())).isSameAs(wordList);
        assertThat(ModeratedTextFilter.choose("live.comments.provider", "tencent", wordList, properties("", null),
                objectMapper, Clock.systemUTC())).isInstanceOf(ModeratedTextFilter.class);
        assertThat(empty.region()).isEqualTo("ap-guangzhou");
        assertThat(empty.reviewAsBlock()).isTrue();
        assertThat(properties("", true).toString()).doesNotContain("moderation-secret");
    }

    private static ListAppender<ILoggingEvent> capture() {
        Logger logger = (Logger) LoggerFactory.getLogger(ModeratedTextFilter.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        return appender;
    }
}
