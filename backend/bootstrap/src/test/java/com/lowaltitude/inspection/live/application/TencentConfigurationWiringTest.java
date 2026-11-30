package com.lowaltitude.inspection.live.application;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.ModerationConfiguration;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.TencentModerationProperties;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/** 配置键真的能绑上：provider=tencent 时按 live.stream.tencent.* 建腾讯云直播；缺项时容器起不来，消息只有配置名。 */
class TencentConfigurationWiringTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withBean(ObjectMapper.class, ObjectMapper::new)
            .withUserConfiguration(LiveStreamConfiguration.class, ModerationConfiguration.class)
            .withPropertyValues("spring.datasource.url=jdbc:postgresql://127.0.0.1/none");

    @Test
    void tencentIsBuiltFromTheBoundSettings() {
        runner.withPropertyValues(
                "live.stream.provider=tencent",
                "live.stream.tencent.secret-id=AKIDwiring",
                "live.stream.tencent.secret-key=wiring-secret",
                "live.stream.tencent.push-domain=push.example.com",
                "live.stream.tencent.play-domain=play.example.com",
                "live.stream.tencent.push-key=pushkey",
                "live.stream.tencent.callback-key=cbkey",
                "live.stream.tencent.url-ttl=2h",
                "platform.moderation.tencent.review-as-block=false"
        ).run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context.getBean(LiveStreamProvider.class)).isInstanceOf(TencentLiveStreamProvider.class);
            TencentLiveStreamProperties bound = context.getBean(TencentLiveStreamProperties.class);
            assertThat(bound.appName()).isEqualTo("live");
            assertThat(bound.urlTtl()).hasHours(2);
            assertThat(context.getBean(TencentModerationProperties.class).reviewAsBlock()).isFalse();
            assertThat(context.getBean(TencentModerationProperties.class).region()).isEqualTo("ap-guangzhou");
        });
    }

    @Test
    void aMissingSettingStopsStartup() {
        runner.withPropertyValues(
                "live.stream.provider=tencent",
                "live.stream.tencent.secret-id=AKIDwiring",
                "live.stream.tencent.secret-key=wiring-secret",
                "live.stream.tencent.play-domain=play.example.com",
                "live.stream.tencent.push-key=pushkey"
        ).run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).rootCause()
                    .hasMessageContaining("LIVE_TENCENT_PUSH_DOMAIN")
                    .hasMessageContaining("LIVE_TENCENT_CALLBACK_KEY")
                    .hasMessageNotContaining("wiring-secret")
                    .hasMessageNotContaining("pushkey");
        });
    }

    @Test
    void withoutAProviderNothingChanges() {
        runner.run(context -> assertThat(context.getBean(LiveStreamProvider.class))
                .isInstanceOf(LiveStreamConfiguration.UnavailableLiveStreamProvider.class));
    }
}
