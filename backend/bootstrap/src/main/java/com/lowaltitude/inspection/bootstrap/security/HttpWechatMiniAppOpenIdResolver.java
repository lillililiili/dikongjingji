package com.lowaltitude.inspection.bootstrap.security;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.trade.application.TradeException;
import com.lowaltitude.inspection.trade.application.TradeException.Error;
import com.lowaltitude.inspection.trade.application.WechatMiniAppOpenIdResolver;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 调用微信小程序 sns/jscode2session，用 wx.login 返回的临时 code 换取当前用户的 openid（JSAPI 支付必填）。
 * 日志中禁止输出 AppSecret、session_key、code 或含密钥的完整 URL。
 */
public class HttpWechatMiniAppOpenIdResolver implements WechatMiniAppOpenIdResolver {

    private static final Logger log = LoggerFactory.getLogger(HttpWechatMiniAppOpenIdResolver.class);

    private final WechatMiniAppProperties properties;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public HttpWechatMiniAppOpenIdResolver(WechatMiniAppProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(properties.effectiveConnectTimeout())
                .build();
    }

    @Override
    public String resolveOpenId(String loginCode) {
        String code = loginCode == null ? "" : loginCode.trim();
        if (code.isEmpty() || code.length() > 128) {
            throw new IllegalArgumentException("loginCode is required for WECHAT_JSAPI");
        }
        if (!properties.isConfigured()) {
            log.warn("WeChat Mini Program jscode2session is not configured");
            throw new TradeException(Error.CHANNEL_UNAVAILABLE);
        }
        String url = properties.effectiveApiBaseUrl()
                + "/sns/jscode2session?appid=" + encode(properties.trimmedAppId())
                + "&secret=" + encode(properties.trimmedAppSecret())
                + "&js_code=" + encode(code)
                + "&grant_type=authorization_code";
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(properties.effectiveReadTimeout())
                    .header("Accept", "application/json")
                    .GET()
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                log.warn("WeChat jscode2session returned HTTP status {}", response.statusCode());
                throw new TradeException(Error.CHANNEL_UNAVAILABLE);
            }
            JsonNode root = objectMapper.readTree(response.body());
            int errcode = root.path("errcode").asInt(0);
            if (errcode == 40029 || errcode == 40163 || errcode == 40226) {
                log.warn("WeChat jscode2session rejected code: errcode={}", errcode);
                throw new IllegalArgumentException("WeChat loginCode is invalid or expired");
            }
            if (errcode != 0) {
                log.warn("WeChat jscode2session failed: errcode={}, errmsg={}",
                        errcode, root.path("errmsg").asText(""));
                throw new TradeException(Error.CHANNEL_UNAVAILABLE);
            }
            String openId = root.path("openid").asText("").trim();
            if (openId.isEmpty() || openId.length() > 128) {
                log.warn("WeChat jscode2session returned empty openid");
                throw new TradeException(Error.CHANNEL_UNAVAILABLE);
            }
            return openId;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            log.warn("WeChat jscode2session request interrupted");
            throw new TradeException(Error.CHANNEL_UNAVAILABLE);
        } catch (IllegalArgumentException error) {
            if (error.getMessage() != null && error.getMessage().startsWith("WeChat loginCode")) {
                throw error;
            }
            log.warn("WeChat jscode2session request failed: {}", error.getClass().getSimpleName());
            throw new TradeException(Error.CHANNEL_UNAVAILABLE);
        } catch (IOException error) {
            log.warn("WeChat jscode2session request failed: {}", error.getClass().getSimpleName());
            throw new TradeException(Error.CHANNEL_UNAVAILABLE);
        }
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }
}
