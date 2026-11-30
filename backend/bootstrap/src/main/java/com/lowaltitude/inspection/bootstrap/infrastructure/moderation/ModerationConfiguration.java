package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** 让弹幕和视频评论的过滤配置都能拿到 platform.moderation.tencent.*（见 {@link ModeratedTextFilter#choose}）。 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(TencentModerationProperties.class)
public class ModerationConfiguration {
}
