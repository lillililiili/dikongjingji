package com.lowaltitude.inspection.bootstrap.infrastructure.tencent;

import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

/**
 * 测试用的本机假腾讯云 API（JDK HttpServer，只监听 127.0.0.1 的随机端口）。每个请求都按收到的真实头和请求体用测试给的
 * 密钥重新算一遍 TC3 签名再比对，对不上回 AuthFailure.SignatureFailure；对得上就回测试设的 Response。
 */
public final class FakeTencentCloudServer implements AutoCloseable {

    public static final Pattern AUTHORIZATION = Pattern.compile(
            "^TC3-HMAC-SHA256 Credential=([^/]+)/(\\d{4}-\\d{2}-\\d{2})/([a-z]+)/tc3_request, "
                    + "SignedHeaders=content-type;host;x-tc-action, Signature=([0-9a-f]{64})$");

    /** 收到的一个请求。 */
    public record Received(Map<String, String> headers, String body, boolean signatureValid) {
    }

    private final HttpServer server;
    private final TencentCloudSigner.Credentials credentials;
    private final List<Received> requests = Collections.synchronizedList(new ArrayList<>());
    private volatile int status = 200;
    private volatile String response = "{\"Response\":{\"RequestId\":\"req-1\"}}";
    private volatile long delayMillis;

    public FakeTencentCloudServer(TencentCloudSigner.Credentials credentials) throws IOException {
        this.credentials = credentials;
        this.server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", this::handle);
        server.start();
    }

    public URI endpoint() {
        return URI.create("http://127.0.0.1:" + server.getAddress().getPort());
    }

    public void respond(int status, String response) {
        this.status = status;
        this.response = response;
    }

    public void delay(long millis) {
        this.delayMillis = millis;
    }

    public List<Received> requests() {
        return List.copyOf(requests);
    }

    private void handle(HttpExchange exchange) throws IOException {
        byte[] body;
        try (InputStream in = exchange.getRequestBody()) {
            body = in.readAllBytes();
        }
        Map<String, String> headers = new LinkedHashMap<>();
        exchange.getRequestHeaders().forEach((name, values) -> headers.put(name.toLowerCase(java.util.Locale.ROOT),
                values.get(0)));
        boolean valid = verify(headers, body);
        requests.add(new Received(headers, new String(body, StandardCharsets.UTF_8), valid));
        if (delayMillis > 0) {
            try {
                Thread.sleep(delayMillis);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
        }
        String answer = valid ? response
                : "{\"Response\":{\"Error\":{\"Code\":\"AuthFailure.SignatureFailure\",\"Message\":\"bad\"},"
                        + "\"RequestId\":\"req-x\"}}";
        byte[] bytes = answer.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(valid ? status : 200, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    private boolean verify(Map<String, String> headers, byte[] body) {
        String authorization = headers.get("authorization");
        String timestamp = headers.get("x-tc-timestamp");
        String action = headers.get("x-tc-action");
        String version = headers.get("x-tc-version");
        if (authorization == null || timestamp == null || action == null || version == null) {
            return false;
        }
        Matcher matcher = AUTHORIZATION.matcher(authorization);
        if (!matcher.matches() || !matcher.group(1).equals(credentials.secretId())) {
            return false;
        }
        if (!TencentCloudSigner.CONTENT_TYPE.equals(headers.get("content-type"))) {
            return false;
        }
        Map<String, String> expected = TencentCloudSigner.headers(URI.create("http://" + headers.get("host")),
                matcher.group(3), version, action, headers.get("x-tc-region"), body,
                Instant.ofEpochSecond(Long.parseLong(timestamp)), credentials);
        return expected.get("Authorization").equals(authorization);
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
