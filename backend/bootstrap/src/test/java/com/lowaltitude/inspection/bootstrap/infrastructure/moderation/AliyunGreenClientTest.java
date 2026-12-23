package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicInteger;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.aliyun.AliyunRpcSigner;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class AliyunGreenClientTest {

    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-22T08:12:34.123Z"), ZoneOffset.UTC);
    private static final Map<String, String> FORM = Map.of("Service", "videoDetection",
            "ServiceParameters", "{\"url\":\"https://example.invalid/测试 x?a=+%2F&b=1\"}");

    private HttpServer server;
    private URI endpoint;
    private final AtomicInteger requests = new AtomicInteger();
    private volatile Received received;
    private volatile int status = 200;
    private volatile String response = "{\"Code\":200,\"RequestId\":\"req\",\"Data\":{\"TaskId\":\"test\"}}";

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        endpoint = URI.create("http://127.0.0.1:" + server.getAddress().getPort());
        server.createContext("/", this::handle);
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            requests.incrementAndGet();
            Map<String, String> headers = new TreeMap<>();
            exchange.getRequestHeaders().forEach((name, values) ->
                    headers.put(name.toLowerCase(Locale.ROOT), values.getFirst()));
            received = new Received(exchange.getRequestMethod(), exchange.getRequestURI(),
                    exchange.getRequestBody().readAllBytes(), headers);
            if (status == 307) {
                exchange.getResponseHeaders().set("Location", "/redirect");
            }
            byte[] body = response.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, body.length);
            exchange.getResponseBody().write(body);
        }
    }

    private AliyunGreenClient client(String token) {
        return new AliyunGreenClient(endpoint, "test-id", "test-secret", token, new ObjectMapper(), CLOCK);
    }

    @ParameterizedTest
    @ValueSource(strings = {"VideoModeration", "VideoModerationResult", "ImageModeration", "TextModerationPlus"})
    void signsTheExactFormAndStsHeaders(String action) throws Exception {
        JsonNode root = client("test-token").call(action, FORM);
        assertThat(root.path("RequestId").asText()).isEqualTo("req");
        assertThat(root.at("/Data/TaskId").asText()).isEqualTo("test");
        assertThat(received.method()).isEqualTo("POST");
        assertThat(received.uri().toString()).isEqualTo("/");
        String[] fields = new String(received.body(), StandardCharsets.UTF_8).split("&");
        assertThat(fields).hasSize(2);
        assertThat(fields[0]).isEqualTo("Service=videoDetection");
        assertThat(URLDecoder.decode(fields[1], StandardCharsets.UTF_8))
                .isEqualTo("ServiceParameters=" + FORM.get("ServiceParameters"));

        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(received.body()));
        Map<String, String> headers = received.headers();
        assertThat(headers).containsEntry("content-type", "application/x-www-form-urlencoded")
                .containsEntry("host", endpoint.getAuthority())
                .containsEntry("x-acs-action", action)
                .containsEntry("x-acs-version", "2022-03-02")
                .containsEntry("x-acs-date", "2026-12-22T08:12:34Z")
                .containsEntry("x-acs-accesskey-id", "test-id")
                .containsEntry("x-acs-security-token", "test-token")
                .containsEntry("x-acs-content-sha256", hash);
        assertThat(headers.get("x-acs-signature-nonce")).isNotBlank();
        TreeMap<String, String> signed = new TreeMap<>();
        headers.forEach((name, value) -> {
            if ("host".equals(name) || "content-type".equals(name) || name.startsWith("x-acs-")) {
                signed.put(name, value);
            }
        });
        // 算法另由短信测试的官方固定向量验证，这里按实际收到的正文摘要和头重建签名。
        assertThat(headers.get("authorization")).isEqualTo(
                AliyunRpcSigner.authorization("POST", "/", "", signed, hash, "test-id", "test-secret"));
    }

    @Test
    void preservesBusinessCodesAndGivesEachRequestAFreshNonceWithoutSts() {
        response = "{\"Code\":280,\"Message\":\"processing\"}";
        AliyunGreenClient client = client(null);
        Map<String, String> query = Map.of("Service", "videoDetection", "ServiceParameters", "{\"taskId\":\"test\"}");
        JsonNode result = client.call("VideoModerationResult", query);
        assertThat(result.path("Code").asInt()).isEqualTo(280);
        assertThat(result.path("Message").asText()).isEqualTo("processing");
        assertThat(received.headers()).doesNotContainKeys("x-acs-security-token", "x-acs-accesskey-id");
        String nonce = received.headers().get("x-acs-signature-nonce");
        client.call("VideoModerationResult", query);
        assertThat(received.headers().get("x-acs-signature-nonce")).isNotEqualTo(nonce);
    }

    @ParameterizedTest
    @ValueSource(ints = {307, 403, 503})
    void neitherFollowsRedirectsNorExposesServerErrors(int error) {
        status = error;
        response = "{\"Code\":200,\"Message\":\"sensitive error detail\"}";
        assertThatThrownBy(() -> client("test-token").call("VideoModeration", FORM))
                .isInstanceOf(IllegalStateException.class).hasMessage("Aliyun Green HTTP " + error).hasNoCause();
        assertThat(requests).hasValue(1);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "sensitive payload", "null", "[]", "{}", "{\"Code\":200} {}",
            "{\"Code\":500,\"Code\":200}"})
    void rejectsInvalidResponsesWithoutEchoingTheirContent(String body) {
        response = body;
        assertThatThrownBy(() -> client(null).call("VideoModeration", FORM))
                .isInstanceOf(IllegalStateException.class).hasMessage("Invalid Aliyun Green response").hasNoCause();
    }

    private record Received(String method, URI uri, byte[] body, Map<String, String> headers) {
    }
}
