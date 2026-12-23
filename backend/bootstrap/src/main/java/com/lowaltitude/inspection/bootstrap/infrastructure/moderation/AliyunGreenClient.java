package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectReader;
import com.lowaltitude.inspection.bootstrap.infrastructure.aliyun.AliyunRpcSigner;

/** Green 2022-03-02 RPC。提交和查询都用表单 POST，业务 Code 和审核结果由调用方判断。 */
public final class AliyunGreenClient {

    private static final Duration TIMEOUT = Duration.ofSeconds(5);
    private final URI endpoint;
    private final String accessKeyId;
    private final String accessKeySecret;
    private final String securityToken;
    private final ObjectReader reader;
    private final Clock clock;
    private final HttpClient http;

    public AliyunGreenClient(URI endpoint, String accessKeyId, String accessKeySecret, String securityToken,
                             ObjectMapper mapper, Clock clock) {
        if (endpoint == null || endpoint.getHost() == null || endpoint.getRawUserInfo() != null
                || endpoint.getRawQuery() != null || endpoint.getRawFragment() != null
                || (!endpoint.getRawPath().isEmpty() && !"/".equals(endpoint.getRawPath()))
                || (!"https".equalsIgnoreCase(endpoint.getScheme()) && !isLocalHttp(endpoint))) {
            throw new IllegalArgumentException("Invalid Aliyun Green endpoint");
        }
        if (accessKeyId == null || accessKeyId.isBlank() || accessKeySecret == null || accessKeySecret.isBlank()) {
            throw new IllegalArgumentException("Missing Aliyun Green credentials");
        }
        this.endpoint = endpoint;
        this.accessKeyId = accessKeyId;
        this.accessKeySecret = accessKeySecret;
        this.securityToken = securityToken;
        this.reader = mapper.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY);
        this.clock = clock;
        this.http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(TIMEOUT).followRedirects(HttpClient.Redirect.NEVER).build();
    }

    private static boolean isLocalHttp(URI endpoint) {
        String host = endpoint.getHost();
        return "http".equalsIgnoreCase(endpoint.getScheme()) && ("127.0.0.1".equals(host)
                || "[::1]".equals(host) || "localhost".equalsIgnoreCase(host));
    }

    public JsonNode call(String action, Map<String, String> parameters) {
        Map<String, String> headers = new HashMap<>();
        headers.put("x-acs-action", action);
        headers.put("x-acs-version", "2022-03-02");
        if (securityToken != null && !securityToken.isBlank()) {
            headers.put("x-acs-accesskey-id", accessKeyId);
            headers.put("x-acs-security-token", securityToken);
        }

        HttpResponse<byte[]> response;
        try {
            HttpRequest request = AliyunRpcSigner.signedFormPost(endpoint, parameters, headers,
                    accessKeyId, accessKeySecret, clock.instant(), UUID.randomUUID().toString(), TIMEOUT);
            response = http.send(request, HttpResponse.BodyHandlers.ofByteArray());
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Aliyun Green request interrupted");
        } catch (IOException | IllegalArgumentException failure) {
            // 底层异常可能含签名头或临时凭证，不能向外透传。
            throw new IllegalStateException("Aliyun Green request failed");
        }
        if (response.statusCode() / 100 != 2) {
            throw new IllegalStateException("Aliyun Green HTTP " + response.statusCode());
        }
        JsonNode root;
        try {
            root = reader.readTree(response.body());
        } catch (IOException malformed) {
            throw new IllegalStateException("Invalid Aliyun Green response");
        }
        if (root == null || !root.isObject() || !root.hasNonNull("Code")) {
            throw new IllegalStateException("Invalid Aliyun Green response");
        }
        return root;
    }
}
