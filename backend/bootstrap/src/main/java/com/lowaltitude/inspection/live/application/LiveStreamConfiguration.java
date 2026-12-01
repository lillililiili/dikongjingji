package com.lowaltitude.inspection.live.application;

import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.live.application.LiveException.Error;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;

/**
 * 直播服务（LiveStreamProvider）。live.stream.provider：
 * tencent = 腾讯云直播（{@link TencentLiveStreamProvider}，2026-11-30 上线决定；必填项没填就不启动）；
 * fake = 本机模拟服务（{@link FakeLiveStreamProvider}），只在 dev profile 下有效；
 * 其他情况一律“不可用”：建不了流（LIVE_STREAM_UNAVAILABLE），回调全部拒绝。模拟服务不会出现在 dev 以外的环境。
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
@EnableConfigurationProperties(TencentLiveStreamProperties.class)
public class LiveStreamConfiguration {

    static final String TENCENT = "tencent";

    @Bean
    LiveStreamProvider liveStreamProvider(
            Environment environment,
            ObjectMapper objectMapper,
            @Value("${live.stream.provider:none}") String provider,
            TencentLiveStreamProperties tencent
    ) {
        return choose(environment, objectMapper, provider, tencent, Clock.systemUTC());
    }

    static LiveStreamProvider choose(Environment environment, ObjectMapper objectMapper, String provider) {
        return choose(environment, objectMapper, provider, null, Clock.systemUTC());
    }

    static LiveStreamProvider choose(Environment environment, ObjectMapper objectMapper, String provider,
                                     TencentLiveStreamProperties tencent, Clock clock) {
        if (TENCENT.equals(provider)) {
            if (tencent == null) {
                throw new IllegalStateException("live.stream.provider=tencent 但没有 live.stream.tencent.* 配置");
            }
            return TencentLiveStreamProvider.create(tencent, objectMapper, clock);
        }
        if ("fake".equals(provider) && environment.acceptsProfiles(Profiles.of("dev & !prod & !staging"))) {
            return new FakeLiveStreamProvider(objectMapper, clock);
        }
        return new UnavailableLiveStreamProvider();
    }

    /** 没有可用的直播服务。 */
    static final class UnavailableLiveStreamProvider implements LiveStreamProvider {

        @Override
        public StreamCredentials createStream(UUID roomId) {
            throw new LiveException(Error.STREAM_UNAVAILABLE);
        }

        @Override
        public StreamCredentials currentCredentials(StreamCredentials stored, Instant roomCreatedAt) {
            return null;
        }

        @Override
        public StreamEvent verifyCallback(Map<String, String> headers, String body) {
            throw new LiveException(Error.CALLBACK_REJECTED);
        }

        @Override
        public void stopStream(String streamId) {
            // 没有流可断。
        }
    }
}
