package com.lowaltitude.inspection.bootstrap.security;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.identity.application.account.AccountException;
import com.lowaltitude.inspection.identity.application.account.AccountException.Error;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** 手机登录和订单发货共用一个稳定凭证缓存。请求地址、令牌和应答原文不能进入日志。 */
public final class WechatMiniAppClient {
    private static final Logger log = LoggerFactory.getLogger(WechatMiniAppClient.class);
    private static final long TOKEN_REFRESH_BUFFER_SECONDS = 300L;

    private final WechatMiniAppProperties properties;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final HttpClient httpClient;
    private final Object tokenLock = new Object();

    private volatile CachedToken cachedToken;

    public WechatMiniAppClient(
            WechatMiniAppProperties properties,
            ObjectMapper objectMapper,
            Clock clock
    ) {
        this.properties = properties;
        this.objectMapper = objectMapper;
        this.clock = clock;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(properties.effectiveConnectTimeout())
                .build();
    }

    public JsonNode post(String path, Map<String, ?> payload) {
        if (!properties.isConfigured() || (!path.matches("/wxa/[a-z_/]+")
                && !path.equals("/cgi-bin/express/delivery/open_msg/get_delivery_list"))) {
            throw new AccountException(Error.WECHAT_AUTH_UNAVAILABLE);
        }
        JsonNode result = call(path, payload, false);
        if (isTokenExpiredOrInvalid(result.path("errcode").asInt())) {
            result = call(path, payload, true);
        }
        return result;
    }

    private JsonNode call(String path, Map<String, ?> payload, boolean refresh) {
        String token = URLEncoder.encode(getStableAccessToken(refresh), StandardCharsets.UTF_8);
        return postJson(properties.effectiveApiBaseUrl() + path + "?access_token=" + token, payload, path);
    }

    private String getStableAccessToken(boolean forceRefresh) {
        Instant now = clock.instant();
        CachedToken current = cachedToken;
        if (!forceRefresh && current != null && now.isBefore(current.refreshAt())) {
            return current.value();
        }
        synchronized (tokenLock) {
            now = clock.instant();
            current = cachedToken;
            if (!forceRefresh && current != null && now.isBefore(current.refreshAt())) {
                return current.value();
            }
            CachedToken fetched = fetchStableAccessToken(forceRefresh);
            cachedToken = fetched;
            return fetched.value();
        }
    }

    private CachedToken fetchStableAccessToken(boolean forceRefresh) {
        String url = properties.effectiveApiBaseUrl() + "/cgi-bin/stable_token";
        Map<String, Object> body = Map.of(
                "grant_type", "client_credential",
                "appid", properties.trimmedAppId(),
                "secret", properties.trimmedAppSecret(),
                "force_refresh", forceRefresh
        );
        JsonNode root = postJson(url, body, "stable_token");
        int errcode = root.path("errcode").asInt(0);
        if (errcode != 0) {
            log.warn("WeChat stable_token failed: errcode={}", errcode);
            throw new AccountException(Error.WECHAT_AUTH_UNAVAILABLE);
        }
        String token = root.path("access_token").asText("");
        if (token.isBlank()) {
            log.warn("WeChat stable_token returned empty access_token");
            throw new AccountException(Error.WECHAT_AUTH_UNAVAILABLE);
        }
        long expiresIn = root.path("expires_in").asLong(7200L);
        long usableSeconds = Math.max(60L, expiresIn - TOKEN_REFRESH_BUFFER_SECONDS);
        return new CachedToken(token, clock.instant().plusSeconds(usableSeconds));
    }

    private JsonNode postJson(String url, Map<String, ?> payload, String operation) {
        try {
            String requestBody = objectMapper.writeValueAsString(payload);
            HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(properties.effectiveReadTimeout())
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(requestBody, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                log.warn("WeChat {} returned HTTP status {}", operation, response.statusCode());
                throw new AccountException(Error.WECHAT_AUTH_UNAVAILABLE);
            }
            return objectMapper.readTree(response.body());
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            log.warn("WeChat {} request interrupted", operation);
            throw new AccountException(Error.WECHAT_AUTH_UNAVAILABLE);
        } catch (IOException | IllegalArgumentException error) {
            log.warn("WeChat {} request failed: {}", operation, error.getClass().getSimpleName());
            throw new AccountException(Error.WECHAT_AUTH_UNAVAILABLE);
        }
    }

    private static boolean isTokenExpiredOrInvalid(int errcode) {
        return errcode == 40001 || errcode == 40014 || errcode == 42001;
    }

    private record CachedToken(String value, Instant refreshAt) {
    }
}
