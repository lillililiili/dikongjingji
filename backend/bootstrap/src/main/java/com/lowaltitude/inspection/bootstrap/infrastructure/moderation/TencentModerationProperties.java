package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import java.util.ArrayList;
import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 腾讯云内容安全文本审核（platform.moderation.tencent.*，2026-11-30 上线决定）。live.comments.provider 或
 * content.comments.provider 是 tencent 时用。密钥只走环境变量；toString 不输出 secretKey。
 *
 * <p>bizType 是控制台里配的审核策略，空表示用默认策略；reviewAsBlock 为 true 时审核结果 Review 也拦下。
 */
@ConfigurationProperties(prefix = "platform.moderation.tencent")
public record TencentModerationProperties(
        String secretId,
        String secretKey,
        String region,
        String bizType,
        Boolean reviewAsBlock
) {

    public static final String DEFAULT_REGION = "ap-guangzhou";

    public TencentModerationProperties {
        secretId = trim(secretId);
        secretKey = trim(secretKey);
        region = trim(region).isEmpty() ? DEFAULT_REGION : trim(region);
        bizType = trim(bizType);
        reviewAsBlock = reviewAsBlock == null || reviewAsBlock;
    }

    /** 没填的必填项对应的环境变量名。 */
    public List<String> missing() {
        List<String> missing = new ArrayList<>();
        if (secretId.isEmpty()) {
            missing.add("PLATFORM_MODERATION_TENCENT_SECRET_ID");
        }
        if (secretKey.isEmpty()) {
            missing.add("PLATFORM_MODERATION_TENCENT_SECRET_KEY");
        }
        return missing;
    }

    /** 启动时用：选了腾讯云审核而密钥没填就不启动，消息只说哪个配置名没填。 */
    public TencentModerationProperties requireComplete(String selectedBy) {
        List<String> missing = missing();
        if (!missing.isEmpty()) {
            throw new IllegalStateException(selectedBy + "=tencent 但以下配置没填：" + String.join(", ", missing));
        }
        return this;
    }

    @Override
    public String toString() {
        return "TencentModerationProperties[region=" + region + ", bizType=" + bizType + ", reviewAsBlock="
                + reviewAsBlock + ", secretId=" + (secretId.isEmpty() ? "<unset>" : secretId)
                + ", secretKey=<redacted>]";
    }

    private static String trim(String value) {
        return value == null ? "" : value.trim();
    }
}
