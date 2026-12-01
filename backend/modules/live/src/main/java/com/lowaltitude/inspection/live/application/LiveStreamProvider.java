package com.lowaltitude.inspection.live.application;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

/**
 * 第三方直播服务端口。启动模块按配置接入腾讯云直播、开发环境的本机模拟服务或不可用实现。
 */
public interface LiveStreamProvider {

    /** 给这个直播间建一路流。服务商不可用时抛 {@link LiveException}（STREAM_UNAVAILABLE）。 */
    StreamCredentials createStream(UUID roomId);

    /**
     * 读取已建流当前可用的地址。固定地址的服务沿用原值；限时地址按原流 ID 续签。
     * 提供方不可用或不能识别该流时返回 null，房间资料与回看仍可读取。
     */
    default StreamCredentials currentCredentials(StreamCredentials stored, Instant roomCreatedAt) {
        return stored;
    }

    /**
     * 验证一条回调并读出事件。签名不对、过期、看不懂时抛 {@link LiveException}（CALLBACK_REJECTED）。
     *
     * @param headers 请求头，名字一律小写
     * @param body    原样的请求体
     */
    StreamEvent verifyCallback(Map<String, String> headers, String body);

    /** 平台客服强制结束：让服务商断掉这路流。失败不影响结束本身。 */
    void stopStream(String streamId);

    /**
     * @param streamId 服务商的流 ID，回调按它找直播间
     * @param pushUrl  推流地址，只给主办方
     * @param playUrl  播放地址，只在直播中给观众
     */
    record StreamCredentials(String streamId, String pushUrl, String playUrl) {
    }

    /** legacyEventId 用于识别升级前同一直播间、同一类型的已收事件。 */
    record StreamEvent(String eventId, String streamId, StreamEventType type, Instant occurredAt, String legacyEventId) {
        public StreamEvent(String eventId, String streamId, StreamEventType type, Instant occurredAt) {
            this(eventId, streamId, type, occurredAt, null);
        }
    }

    enum StreamEventType {
        STARTED,
        INTERRUPTED,
        ENDED
    }
}
