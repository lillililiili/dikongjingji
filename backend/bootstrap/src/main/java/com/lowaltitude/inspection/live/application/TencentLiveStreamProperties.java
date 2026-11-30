package com.lowaltitude.inspection.live.application;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 腾讯云直播（live.stream.tencent.*，2026-11-30 上线决定）：推流、播放域名和它们的鉴权 key、事件回调 key、API 密钥。
 * 全部从环境变量来，仓库里只有占位；toString 不输出任何 key。
 *
 * <p>urlTtl 是推流、播放地址的有效期（默认 24 小时）；playKey 为空表示播放域名没开鉴权，播放地址不带 txSecret。
 */
@ConfigurationProperties(prefix = "live.stream.tencent")
public record TencentLiveStreamProperties(
        String secretId,
        String secretKey,
        String pushDomain,
        String playDomain,
        String appName,
        String pushKey,
        String playKey,
        String callbackKey,
        Duration urlTtl
) {

    public static final String DEFAULT_APP_NAME = "live";
    public static final Duration DEFAULT_URL_TTL = Duration.ofHours(24);

    public TencentLiveStreamProperties {
        secretId = trim(secretId);
        secretKey = trim(secretKey);
        pushDomain = trim(pushDomain);
        playDomain = trim(playDomain);
        appName = trim(appName).isEmpty() ? DEFAULT_APP_NAME : trim(appName);
        pushKey = trim(pushKey);
        playKey = trim(playKey);
        callbackKey = trim(callbackKey);
        urlTtl = urlTtl == null || urlTtl.isZero() || urlTtl.isNegative() ? DEFAULT_URL_TTL : urlTtl;
    }

    /** 没填的必填项对应的环境变量名；空表示能用。播放鉴权 key 可以不填。 */
    public List<String> missing() {
        List<String> missing = new ArrayList<>();
        if (secretId.isEmpty()) {
            missing.add("LIVE_TENCENT_SECRET_ID");
        }
        if (secretKey.isEmpty()) {
            missing.add("LIVE_TENCENT_SECRET_KEY");
        }
        if (pushDomain.isEmpty()) {
            missing.add("LIVE_TENCENT_PUSH_DOMAIN");
        }
        if (playDomain.isEmpty()) {
            missing.add("LIVE_TENCENT_PLAY_DOMAIN");
        }
        if (pushKey.isEmpty()) {
            missing.add("LIVE_TENCENT_PUSH_KEY");
        }
        if (callbackKey.isEmpty()) {
            missing.add("LIVE_TENCENT_CALLBACK_KEY");
        }
        return missing;
    }

    /** 启动时用：有必填项没填就不让后端启动，消息只说哪个配置名没填。 */
    public TencentLiveStreamProperties requireComplete() {
        List<String> missing = missing();
        if (!missing.isEmpty()) {
            throw new IllegalStateException("live.stream.provider=tencent 但以下配置没填：" + String.join(", ", missing));
        }
        return this;
    }

    @Override
    public String toString() {
        return "TencentLiveStreamProperties[pushDomain=" + pushDomain + ", playDomain=" + playDomain + ", appName="
                + appName + ", urlTtl=" + urlTtl + ", secretId=" + (secretId.isEmpty() ? "<unset>" : secretId)
                + ", secretKey=<redacted>, pushKey=<redacted>, playKey=<redacted>, callbackKey=<redacted>]";
    }

    private static String trim(String value) {
        return value == null ? "" : value.trim();
    }
}
