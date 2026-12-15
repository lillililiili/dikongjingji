package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import java.time.Clock;
import java.util.Locale;
import java.util.function.Predicate;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 弹幕（M20）和视频评论（M19）共用的过滤：本地词表先拦一道，词表放过的再送腾讯云文本审核。
 * Block 拦；Review 按 reviewAsBlock（默认拦）；Pass 放行。审核调用失败（网络、超时、非 200、签名错、看不懂）时降级为只按
 * 词表判断（词表已经放过，所以放行），记一条 WARN，只写文字长度，不写正文。
 */
public final class ModeratedTextFilter implements Predicate<String> {

    public static final String NONE = "none";
    public static final String TENCENT = "tencent";

    private static final Logger log = LoggerFactory.getLogger(ModeratedTextFilter.class);

    private final String name;
    private final Predicate<String> wordList;
    private final TencentTextModerationClient moderation;
    private final boolean reviewAsBlock;

    public ModeratedTextFilter(String name, Predicate<String> wordList, TencentTextModerationClient moderation,
                               boolean reviewAsBlock) {
        this.name = name;
        this.wordList = wordList;
        this.moderation = moderation;
        this.reviewAsBlock = reviewAsBlock;
    }

    /**
     * 按 provider 选：none（或空）只用词表；tencent 用词表加腾讯云（密钥没填就不启动）；别的值不启动。
     *
     * @param providerKey 配置名，只用于日志和启动失败的消息（如 content.comments.provider）
     */
    public static Predicate<String> choose(String providerKey, String provider, Predicate<String> wordList,
                                           TencentModerationProperties properties, ObjectMapper objectMapper,
                                           Clock clock) {
        String selected = provider == null || provider.isBlank() ? NONE : provider.trim().toLowerCase(Locale.ROOT);
        if (NONE.equals(selected)) {
            return wordList;
        }
        if (!TENCENT.equals(selected)) {
            throw new IllegalStateException(providerKey + " 只能是 none 或 tencent");
        }
        properties.requireComplete(providerKey);
        return new ModeratedTextFilter(providerKey, wordList,
                TencentTextModerationClient.create(properties, objectMapper, clock), properties.reviewAsBlock());
    }

    @Override
    public boolean test(String text) {
        if (wordList.test(text)) {
            return true;
        }
        if (text == null || text.isBlank()) {
            return false;
        }
        try {
            return switch (moderation.moderate(text)) {
                case BLOCK -> true;
                case REVIEW -> reviewAsBlock;
                case PASS -> false;
            };
        } catch (RuntimeException failed) {
            log.warn("{}: tencent text moderation failed, falling back to the word list (text length {}): {}",
                    name, text.length(), failed.getMessage());
            return false;
        }
    }
}
