package com.lowaltitude.inspection.platform.wechat;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** 使用独立的公众号凭据。票据可复用，失败后短暂冷却，避免每次进入页面都请求微信。 */
@Component
final class WechatScanTicket {
    private static final String API = "https://api.weixin.qq.com/cgi-bin/";
    private static final Duration TIMEOUT = Duration.ofSeconds(3);
    private final String appId;
    private final String secret;
    private final ObjectMapper json;
    private final HttpClient client;
    private String ticket;
    private Instant refreshAfter = Instant.EPOCH;

    @Autowired
    WechatScanTicket(@Value("${platform.wechat-scan.app-id:}") String appId,
            @Value("${platform.wechat-scan.app-secret:}") String secret, ObjectMapper json) {
        this(appId, secret, json, HttpClient.newBuilder().connectTimeout(TIMEOUT).build());
    }

    WechatScanTicket(String appId, String secret, ObjectMapper json, HttpClient client) {
        this.appId = appId;
        this.secret = secret;
        this.json = json;
        this.client = client;
    }

    String appId() { return appId; }

    synchronized String current() {
        if (appId.isBlank() || secret.isBlank()) return null;
        Instant now = Instant.now();
        if (now.isBefore(refreshAfter)) return ticket;
        ticket = null;
        refreshAfter = now.plusSeconds(30);
        try {
            String body = json.writeValueAsString(Map.of("grant_type", "client_credential", "appid", appId,
                    "secret", secret, "force_refresh", false));
            JsonNode token = request(HttpRequest.newBuilder(URI.create(API + "stable_token"))
                    .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)));
            String access = token.path("access_token").asText("");
            if (access.isBlank()) return null;
            JsonNode reply = request(HttpRequest.newBuilder(URI.create(API + "ticket/getticket?access_token="
                    + URLEncoder.encode(access, StandardCharsets.UTF_8) + "&type=jsapi")).GET());
            String value = reply.path("ticket").asText("");
            int ttl = reply.path("expires_in").asInt();
            if (reply.path("errcode").asInt(-1) == 0 && !value.isBlank() && ttl > 120) {
                ticket = value;
                refreshAfter = now.plusSeconds(Math.min(7200, ttl) - 120L);
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (IOException | IllegalArgumentException unavailable) {
            // 微信请求地址含凭据，异常和返回正文均不写日志。
            return null;
        }
        return ticket;
    }

    private JsonNode request(HttpRequest.Builder request) throws IOException, InterruptedException {
        HttpResponse<String> response = client.send(request.timeout(TIMEOUT).build(),
                HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (response.statusCode() != 200) throw new IOException("WeChat unavailable");
        JsonNode data = json.readTree(response.body());
        if (data == null || !data.isObject()) throw new IOException("Invalid WeChat response");
        return data;
    }
}
