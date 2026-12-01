package com.lowaltitude.inspection.live.application;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.TencentCloudApiClient;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.TencentCloudSigner;
import com.lowaltitude.inspection.live.application.LiveException.Error;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 腾讯云直播（CSS）的 {@link LiveStreamProvider}（2026-11-30 上线决定；live.stream.provider=tencent）。不用 SDK。
 *
 * <ul>
 *   <li>建流：不调接口。流名 room-&lt;直播间 ID 前 8 位&gt;-&lt;秒级时间戳&gt;；推流地址按腾讯云的推流鉴权算法
 *       rtmp://推流域名/AppName/流名?txSecret=MD5(key + 流名 + txTime)&amp;txTime=过期时间的十六进制；播放地址
 *       https://播放域名/AppName/流名.m3u8，播放域名开了鉴权（配了 playKey）时同样带 txSecret / txTime。</li>
 *   <li>回调：腾讯云直播的事件回调是 JSON 请求体，带 t（回调过期时间，秒）和 sign = MD5(回调 key + t)。sign 不对、t 已过、
 *       看不懂的一律 CALLBACK_REJECTED。event_type 1（推流）→ STARTED，0（断流）→ INTERRUPTED；别的事件类型（录制、
 *       截图等）不该配到这个地址上，收到按拒绝处理。同一轮推流和断流共用 sequence，每个事件按流、序号和类型去重；
 *       缺少序号时使用事件时间。
 *       腾讯云分不出主播主动结束和网络断流，所以这里不产生 ENDED；直播间什么时候算结束仍由业务规则决定。</li>
 *   <li>强制结束：调 DropLiveStream 断掉这路流；失败只记 WARN（端口约定失败不影响结束）。</li>
 * </ul>
 */
public final class TencentLiveStreamProvider implements LiveStreamProvider {

    static final String API_SERVICE = "live";
    static final String API_VERSION = "2018-08-01";
    static final String API_ENDPOINT = "https://live.tencentcloudapi.com";
    static final String DROP_LIVE_STREAM = "DropLiveStream";
    static final int EVENT_PUSH_STARTED = 1;
    static final int EVENT_PUSH_STOPPED = 0;

    private static final Logger log = LoggerFactory.getLogger(TencentLiveStreamProvider.class);

    private final TencentLiveStreamProperties properties;
    private final TencentCloudApiClient api;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    public TencentLiveStreamProvider(TencentLiveStreamProperties properties, TencentCloudApiClient api,
                                     ObjectMapper objectMapper, Clock clock) {
        this.properties = properties.requireComplete();
        this.api = api;
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    /** 用生产接口地址建一个。 */
    public static TencentLiveStreamProvider create(TencentLiveStreamProperties properties, ObjectMapper objectMapper,
                                                   Clock clock) {
        properties.requireComplete();
        TencentCloudApiClient api = new TencentCloudApiClient(
                new TencentCloudApiClient.Service(java.net.URI.create(API_ENDPOINT), API_SERVICE, API_VERSION, null),
                new TencentCloudSigner.Credentials(properties.secretId(), properties.secretKey()), objectMapper, clock);
        return new TencentLiveStreamProvider(properties, api, objectMapper, clock);
    }

    @Override
    public StreamCredentials createStream(UUID roomId) {
        Instant now = clock.instant();
        String streamId = "room-" + roomId.toString().replace("-", "").substring(0, 8) + "-" + now.getEpochSecond();
        return signCredentials(streamId, now, now);
    }

    @Override
    public StreamCredentials currentCredentials(StreamCredentials stored, Instant roomCreatedAt) {
        // Existing Tencent rooms use this ID format. Never turn a development stream into a Tencent stream.
        if (!stored.streamId().matches("room-[0-9a-f]{8}-[0-9]+")) {
            return null;
        }
        return signCredentials(stored.streamId(), clock.instant(), roomCreatedAt);
    }

    private StreamCredentials signCredentials(String streamId, Instant now, Instant roomCreatedAt) {
        // The App polls every 15 seconds. Keep the URL stable for half the TTL, leaving the second
        // half for a player or streaming tool to connect. All backend instances derive the same URL.
        long ttlSeconds = Math.max(1, properties.urlTtl().getSeconds());
        long windowSeconds = Math.max(1, ttlSeconds / 2);
        long elapsed = Math.max(0, now.getEpochSecond() - roomCreatedAt.getEpochSecond());
        long expiresAt = now.getEpochSecond() + ttlSeconds - elapsed % windowSeconds;
        String pushUrl = pushUrl(properties.pushDomain(), properties.appName(), streamId, properties.pushKey(),
                expiresAt);
        String playUrl = playUrl(properties.playDomain(), properties.appName(), streamId, properties.playKey(),
                expiresAt);
        return new StreamCredentials(streamId, pushUrl, playUrl);
    }

    /** 腾讯云推流鉴权：txTime 是过期时间（秒）的大写十六进制，txSecret = MD5(key + 流名 + txTime)。 */
    static String pushUrl(String pushDomain, String appName, String streamName, String key, long expiresAtSeconds) {
        return "rtmp://" + pushDomain + "/" + appName + "/" + streamName + "?" + authQuery(key, streamName,
                expiresAtSeconds);
    }

    /** HLS 播放地址；key 为空表示播放域名没开鉴权。 */
    static String playUrl(String playDomain, String appName, String streamName, String key, long expiresAtSeconds) {
        String url = "https://" + playDomain + "/" + appName + "/" + streamName + ".m3u8";
        return key == null || key.isEmpty() ? url : url + "?" + authQuery(key, streamName, expiresAtSeconds);
    }

    static String authQuery(String key, String streamName, long expiresAtSeconds) {
        String txTime = Long.toHexString(expiresAtSeconds).toUpperCase(Locale.ROOT);
        return "txSecret=" + TencentCloudSigner.md5Hex(key + streamName + txTime) + "&txTime=" + txTime;
    }

    @Override
    public StreamEvent verifyCallback(Map<String, String> headers, String body) {
        JsonNode node;
        try {
            node = objectMapper.readTree(body == null ? "" : body);
        } catch (Exception unreadable) {
            throw new LiveException(Error.CALLBACK_REJECTED);
        }
        if (node == null || !node.isObject()) {
            throw new LiveException(Error.CALLBACK_REJECTED);
        }
        String expiry = text(node, "t");
        String sign = text(node, "sign");
        if (expiry == null || sign == null || !expiry.matches("\\d{1,19}")) {
            throw new LiveException(Error.CALLBACK_REJECTED);
        }
        byte[] expected = TencentCloudSigner.md5Hex(properties.callbackKey() + expiry)
                .getBytes(StandardCharsets.US_ASCII);
        if (!MessageDigest.isEqual(expected, sign.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.US_ASCII))) {
            throw new LiveException(Error.CALLBACK_REJECTED);
        }
        if (clock.instant().getEpochSecond() > Long.parseLong(expiry)) {
            throw new LiveException(Error.CALLBACK_REJECTED);
        }
        String streamId = text(node, "stream_id");
        String eventTime = text(node, "event_time");
        JsonNode eventType = node.path("event_type");
        if (streamId == null || eventTime == null || !eventTime.matches("\\d{1,19}") || !eventType.canConvertToInt()) {
            throw new LiveException(Error.CALLBACK_REJECTED);
        }
        StreamEventType type = switch (eventType.asInt()) {
            case EVENT_PUSH_STARTED -> StreamEventType.STARTED;
            case EVENT_PUSH_STOPPED -> StreamEventType.INTERRUPTED;
            default -> throw new LiveException(Error.CALLBACK_REJECTED);
        };
        String sequence = text(node, "sequence");
        String legacyId = sequence != null ? sequence : streamId + "|" + eventTime + "|" + eventType.asInt();
        // 流名加长度前缀，序号和时间使用不同前缀；摘要始终能放进 event_id (varchar(80))。
        String identity = streamId.length() + ":" + streamId + ":" + type.name() + ":"
                + (sequence == null ? "time:" + eventTime : "seq:" + sequence);
        String eventId = "tencent:" + TencentCloudSigner.sha256Hex(identity.getBytes(StandardCharsets.UTF_8));
        return new StreamEvent(eventId, streamId, type, Instant.ofEpochSecond(Long.parseLong(eventTime)), legacyId);
    }

    @Override
    public void stopStream(String streamId) {
        Map<String, String> parameters = new LinkedHashMap<>();
        parameters.put("StreamName", streamId);
        parameters.put("DomainName", properties.pushDomain());
        parameters.put("AppName", properties.appName());
        try {
            api.call(DROP_LIVE_STREAM, parameters);
        } catch (RuntimeException failed) {
            log.warn("tencent live DropLiveStream failed for stream {}: {}", streamId, failed.getMessage());
        }
    }

    /** 字段的文本值（数字也转成文本）；缺失、null、空串都当没有。 */
    private static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull() || value.isContainerNode()) {
            return null;
        }
        String text = value.asText().trim();
        return text.isEmpty() ? null : text;
    }
}
