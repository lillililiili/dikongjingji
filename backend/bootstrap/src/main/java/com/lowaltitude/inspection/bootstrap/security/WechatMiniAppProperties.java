package com.lowaltitude.inspection.bootstrap.security;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** 微信小程序手机号快捷登录配置（仅从环境变量读取密钥）。 */
@ConfigurationProperties(prefix = "identity.wechat-miniapp")
public record WechatMiniAppProperties(
        String appId,
        String appSecret,
        String apiBaseUrl,
        Duration connectTimeout,
        Duration readTimeout
) {
    private static final String DEFAULT_API_BASE_URL = "https://api.weixin.qq.com";
    private static final Duration DEFAULT_CONNECT_TIMEOUT = Duration.ofSeconds(3);
    private static final Duration DEFAULT_READ_TIMEOUT = Duration.ofSeconds(5);

    public String trimmedAppId() {
        return appId == null ? "" : appId.trim();
    }

    public String trimmedAppSecret() {
        return appSecret == null ? "" : appSecret.trim();
    }

    public String effectiveApiBaseUrl() {
        String base = apiBaseUrl == null || apiBaseUrl.isBlank() ? DEFAULT_API_BASE_URL : apiBaseUrl.trim();
        while (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        return base;
    }

    public Duration effectiveConnectTimeout() {
        return connectTimeout == null || connectTimeout.isZero() || connectTimeout.isNegative()
                ? DEFAULT_CONNECT_TIMEOUT
                : connectTimeout;
    }

    public Duration effectiveReadTimeout() {
        return readTimeout == null || readTimeout.isZero() || readTimeout.isNegative()
                ? DEFAULT_READ_TIMEOUT
                : readTimeout;
    }

    public boolean isConfigured() {
        return !trimmedAppId().isEmpty() && !trimmedAppSecret().isEmpty();
    }
}
