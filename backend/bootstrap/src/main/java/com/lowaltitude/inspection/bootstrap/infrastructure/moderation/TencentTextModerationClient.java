package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.TencentCloudApiClient;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.TencentCloudException;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.TencentCloudSigner;

/**
 * 腾讯云内容安全文本审核 TextModeration（tms.tencentcloudapi.com，接口版本 2020-12-29），TC3 签名自己算，不用 SDK。
 * Content 按接口要求做 Base64（UTF-8）。超时 3 秒。调用失败抛 {@link TencentCloudException}，由调用方降级。
 */
public final class TencentTextModerationClient {

    static final String SERVICE = "tms";
    static final String VERSION = "2020-12-29";
    static final String ACTION = "TextModeration";
    static final URI ENDPOINT = URI.create("https://tms.tencentcloudapi.com");

    /** 审核建议。 */
    public enum Suggestion {
        PASS,
        REVIEW,
        BLOCK
    }

    private final TencentCloudApiClient api;
    private final String bizType;

    public TencentTextModerationClient(TencentCloudApiClient api, String bizType) {
        this.api = api;
        this.bizType = bizType == null ? "" : bizType.trim();
    }

    /** 用生产接口地址建一个。 */
    public static TencentTextModerationClient create(TencentModerationProperties properties, ObjectMapper objectMapper,
                                                     Clock clock) {
        return create(properties, ENDPOINT, objectMapper, clock);
    }

    static TencentTextModerationClient create(TencentModerationProperties properties, URI endpoint,
                                              ObjectMapper objectMapper, Clock clock) {
        TencentCloudApiClient api = new TencentCloudApiClient(
                new TencentCloudApiClient.Service(endpoint, SERVICE, VERSION, properties.region()),
                new TencentCloudSigner.Credentials(properties.secretId(), properties.secretKey()), objectMapper, clock);
        return new TencentTextModerationClient(api, properties.bizType());
    }

    public Suggestion moderate(String text) {
        Map<String, String> parameters = new LinkedHashMap<>();
        parameters.put("Content", Base64.getEncoder().encodeToString(
                (text == null ? "" : text).getBytes(StandardCharsets.UTF_8)));
        if (!bizType.isEmpty()) {
            parameters.put("BizType", bizType);
        }
        JsonNode response = api.call(ACTION, parameters);
        String suggestion = response.path("Suggestion").asText("");
        return switch (suggestion) {
            case "Pass" -> Suggestion.PASS;
            case "Review" -> Suggestion.REVIEW;
            case "Block" -> Suggestion.BLOCK;
            default -> throw new TencentCloudException("UNREADABLE", ACTION + " answered an unknown suggestion");
        };
    }
}
