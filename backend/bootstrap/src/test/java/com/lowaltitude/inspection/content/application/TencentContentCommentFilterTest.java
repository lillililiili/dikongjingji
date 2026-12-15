package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.time.Clock;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.TencentModerationProperties;
import com.lowaltitude.inspection.content.infrastructure.ContentWordListFilter;
import org.junit.jupiter.api.Test;

/** 视频评论的过滤按 content.comments.provider 选：none 是内容模块的词表，tencent 要密钥；启动配置里有这个键。 */
class TencentContentCommentFilterTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void noneKeepsTheContentWordListAndTencentNeedsSecrets() throws Exception {
        TencentModerationProperties empty = new TencentModerationProperties(null, null, null, null, null);

        ContentTextFilter none = ContentModerationConfiguration.textFilter("none", empty, objectMapper,
                Clock.systemUTC());
        assertThat(none).isInstanceOf(ContentWordListFilter.class);
        assertThat(none.blocks("加 微 信聊")).isTrue();
        assertThat(none.blocks("拍得真清楚")).isFalse();

        assertThatThrownBy(() -> ContentModerationConfiguration.textFilter("tencent", empty, objectMapper,
                Clock.systemUTC()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("content.comments.provider")
                .hasMessageContaining("PLATFORM_MODERATION_TENCENT_SECRET_KEY");
        ContentTextFilter tencent = ContentModerationConfiguration.textFilter("tencent",
                new TencentModerationProperties("AKIDx", "secret", null, null, null), objectMapper, Clock.systemUTC());
        assertThat(tencent).isNotInstanceOf(ContentWordListFilter.class);
        // 词表命中时不调接口，直接拦。
        assertThat(tencent.blocks("加微信")).isTrue();

        String yaml = java.nio.file.Files.readString(java.nio.file.Path.of("src", "main", "resources",
                "application.yml"), StandardCharsets.UTF_8);
        assertThat(yaml).contains("provider: ${CONTENT_COMMENT_PROVIDER:none}",
                "secret-id: ${PLATFORM_MODERATION_TENCENT_SECRET_ID:}",
                "review-as-block: ${PLATFORM_MODERATION_REVIEW_AS_BLOCK:true}")
                // 直播（M20）已于 2026-12-15 删除，配置里不再有直播的服务商和密钥。
                .doesNotContain("LIVE_COMMENT_PROVIDER", "LIVE_TENCENT_");
    }
}
