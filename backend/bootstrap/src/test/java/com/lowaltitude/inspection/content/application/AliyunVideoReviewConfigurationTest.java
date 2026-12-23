package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Optional;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.AliyunVideoAutoReview;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.TencentModerationProperties;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class AliyunVideoReviewConfigurationTest {
    record Consumer(Optional<VideoAutoReview> provider) {}

    private final ApplicationContextRunner context = new ApplicationContextRunner()
            .withPropertyValues("spring.datasource.url=unused", "content.video-review.provider=aliyun")
            .withBean(ObjectMapper.class, () -> new ObjectMapper())
            .withBean(TencentModerationProperties.class,
                    () -> new TencentModerationProperties("comment-id", "comment-key", null, null, null))
            .withBean(Consumer.class)
            .withUserConfiguration(ContentModerationConfiguration.class);

    @Test
    void incompleteKeysDoNotEnableCloudCallsOrFallBackToCommentCredentials() {
        context.run(ctx -> assertThat(ctx.getBean(Consumer.class).provider()).isEmpty());
        context.withPropertyValues("content.video-review.aliyun.access-key-id=only-id")
                .run(ctx -> assertThat(ctx.getBean(Consumer.class).provider()).isEmpty());
    }

    @Test
    void explicitOffOverridesCredentials() {
        var configured = context.withPropertyValues("content.video-review.aliyun.access-key-id=test",
                "content.video-review.aliyun.access-key-secret=test");
        configured.run(ctx -> assertThat(ctx.getBean(Consumer.class).provider().orElseThrow())
                .isInstanceOf(AliyunVideoAutoReview.class));
        configured.withPropertyValues("content.video-review.provider=none")
                .run(ctx -> assertThat(ctx.getBean(Consumer.class).provider()).isEmpty());
    }
}
