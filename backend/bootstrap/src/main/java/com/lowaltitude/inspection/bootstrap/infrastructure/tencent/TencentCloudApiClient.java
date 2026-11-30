package com.lowaltitude.inspection.bootstrap.infrastructure.tencent;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 腾讯云 API 3.0 的最小客户端：POST 一个 JSON 请求到某个产品的接口地址，带 TC3 签名头，读回 Response。
 * 用 JDK HttpClient，不跟随重定向；默认 3 秒连接、3 秒读。一个实例对应一个产品（live、tms）。
 *
 * <p>任何失败都抛 {@link TencentCloudException}：连不上、超时、不是 200、读不懂、Response 里有 Error。调用方决定是记日志
 * 还是降级。请求体和响应体都不写进异常消息。
 */
public final class TencentCloudApiClient {

    public static final Duration DEFAULT_TIMEOUT = Duration.ofSeconds(3);

    /** 产品接口：endpoint 如 https://live.tencentcloudapi.com，service 是产品名，version 是接口版本，region 可空。 */
    public record Service(URI endpoint, String service, String version, String region) {

        public Service {
            if (endpoint == null || endpoint.getHost() == null) {
                throw new IllegalArgumentException("endpoint with a host is required");
            }
            if (service == null || service.isBlank() || version == null || version.isBlank()) {
                throw new IllegalArgumentException("service and version are required");
            }
        }
    }

    private final Service service;
    private final TencentCloudSigner.Credentials credentials;
    private final HttpClient http;
    private final Duration requestTimeout;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    public TencentCloudApiClient(Service service, TencentCloudSigner.Credentials credentials, ObjectMapper objectMapper,
                                 Clock clock) {
        this(service, credentials, objectMapper, clock, httpClient(DEFAULT_TIMEOUT), DEFAULT_TIMEOUT);
    }

    public TencentCloudApiClient(Service service, TencentCloudSigner.Credentials credentials, ObjectMapper objectMapper,
                                 Clock clock, HttpClient http, Duration requestTimeout) {
        this.service = service;
        this.credentials = credentials;
        this.objectMapper = objectMapper;
        this.clock = clock;
        this.http = http;
        this.requestTimeout = requestTimeout == null ? DEFAULT_TIMEOUT : requestTimeout;
    }

    public static HttpClient httpClient(Duration connectTimeout) {
        return HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(connectTimeout == null ? DEFAULT_TIMEOUT : connectTimeout)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    /** 调一个接口，返回它的 Response 节点（已确认没有 Error）。 */
    public JsonNode call(String action, Map<String, ?> parameters) {
        byte[] body;
        try {
            body = objectMapper.writeValueAsBytes(parameters);
        } catch (IOException unexpected) {
            throw new TencentCloudException("UNWRITABLE", "request could not be serialised", unexpected);
        }
        HttpRequest.Builder request = HttpRequest.newBuilder(service.endpoint().resolve("/"))
                .timeout(requestTimeout)
                .POST(HttpRequest.BodyPublishers.ofByteArray(body));
        TencentCloudSigner.headers(service.endpoint(), service.service(), service.version(), action, service.region(),
                body, clock.instant(), credentials).forEach(request::header);
        HttpResponse<byte[]> response;
        try {
            response = http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
        } catch (HttpTimeoutException timeout) {
            throw new TencentCloudException("TIMEOUT", action + " timed out", timeout);
        } catch (IOException io) {
            throw new TencentCloudException("IO", action + " could not be sent", io);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new TencentCloudException("INTERRUPTED", action + " was interrupted", interrupted);
        }
        JsonNode root;
        try {
            root = objectMapper.readTree(response.body());
        } catch (IOException unreadable) {
            throw new TencentCloudException("UNREADABLE", action + " answered HTTP " + response.statusCode()
                    + " with an unreadable body", unreadable);
        }
        JsonNode result = root.path("Response");
        JsonNode error = result.path("Error");
        if (!error.isMissingNode()) {
            throw new TencentCloudException(error.path("Code").asText("UNKNOWN"),
                    action + " rejected: " + error.path("Code").asText("UNKNOWN") + " (HTTP " + response.statusCode()
                            + ", request " + result.path("RequestId").asText("-") + ")");
        }
        if (response.statusCode() != 200) {
            throw new TencentCloudException("HTTP_" + response.statusCode(),
                    action + " answered HTTP " + response.statusCode());
        }
        if (result.isMissingNode()) {
            throw new TencentCloudException("UNREADABLE", action + " answered without a Response");
        }
        return result;
    }
}
