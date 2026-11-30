package com.lowaltitude.inspection.content.application;

import java.time.Clock;
import java.util.function.Predicate;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.ModeratedTextFilter;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.TencentModerationProperties;
import com.lowaltitude.inspection.content.infrastructure.ContentWordListFilter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

/**
 * 视频评论（M19）的过滤（ContentTextFilter）：内容模块自带的词表（ContentWordListFilter）先拦一道；
 * content.comments.provider=tencent 时词表放过的再送腾讯云文本审核，审核调用失败时降级为只按词表。
 * 标 @Primary：内容模块里那个 @ConditionalOnMissingBean 的词表 bean 不管先后注册，注入的都是这一个。
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class ContentModerationConfiguration {

    @Bean
    @Primary
    ContentTextFilter moderatedContentTextFilter(
            @Value("${content.comments.provider:none}") String provider,
            TencentModerationProperties moderation,
            ObjectMapper objectMapper
    ) {
        return textFilter(provider, moderation, objectMapper, Clock.systemUTC());
    }

    static ContentTextFilter textFilter(String provider, TencentModerationProperties moderation,
                                        ObjectMapper objectMapper, Clock clock) {
        ContentWordListFilter wordList = new ContentWordListFilter();
        Predicate<String> chosen = ModeratedTextFilter.choose("content.comments.provider", provider, wordList::blocks,
                moderation, objectMapper, clock);
        return chosen instanceof ModeratedTextFilter moderated ? moderated::test : wordList;
    }
}
