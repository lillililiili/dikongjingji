package com.lowaltitude.inspection.live.application;

import java.time.Clock;
import java.util.List;
import java.util.function.Predicate;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.ModeratedTextFilter;
import com.lowaltitude.inspection.bootstrap.infrastructure.moderation.TencentModerationProperties;
import com.lowaltitude.inspection.identity.domain.IdentityOrganizationPort;
import com.lowaltitude.inspection.identity.domain.IdentityProfile;
import com.lowaltitude.inspection.identity.domain.IdentityProfilePort;
import com.lowaltitude.inspection.ops.CatalogReferenceGuard;
import com.lowaltitude.inspection.support.application.SupportService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 直播（M20）的端口接到身份模块（机构名、显示名）、客服反馈（举报弹幕）和关键词过滤。
 * 直播提醒的站内信在 notification.application.LiveNotificationsConfiguration 里接（事务提交后写）。
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class LivePortsConfiguration {

    /** 举报弹幕在客服反馈里的类型：内容有误。 */
    static final String REPORT_FEEDBACK_TYPE = "CONTENT";
    /** 举报的来源（客服反馈 V002）：直播弹幕。对象是弹幕，所在的是直播间。 */
    static final String REPORT_SOURCE = "LIVE_COMMENT_REPORT";

    @Bean
    LivePorts.ItemReferences liveItemReferences(CatalogReferenceGuard guard) {
        return guard::allowsReference;
    }

    @Bean
    LivePorts.Organizations liveOrganizations(IdentityOrganizationPort organizations) {
        return organizationId -> organizations.findActiveOrganization(organizationId).map(found -> found.name());
    }

    @Bean
    LivePorts.Profiles liveProfiles(IdentityProfilePort profiles) {
        return accountId -> profiles.findProfile(accountId).map(IdentityProfile::displayName);
    }

    @Bean
    LivePorts.Reports liveReports(SupportService support) {
        return reports(support);
    }

    static LivePorts.Reports reports(SupportService support) {
        return (accountId, idempotencyKey, text, roomId, commentId) -> support.report(accountId, idempotencyKey,
                REPORT_FEEDBACK_TYPE, text, REPORT_SOURCE, commentId, roomId);
    }

    /**
     * 弹幕过滤：词表（live.comments.blocked-words，逗号分隔）先拦一道；live.comments.provider=tencent 时词表放过的再送
     * 腾讯云文本审核，审核调用失败时降级为只按词表（ModeratedTextFilter）。
     */
    @Bean
    LivePorts.CommentFilter liveCommentFilter(
            @Value("${live.comments.blocked-words:}") List<String> words,
            @Value("${live.comments.provider:none}") String provider,
            TencentModerationProperties moderation,
            ObjectMapper objectMapper
    ) {
        return commentFilter(words, provider, moderation, objectMapper, Clock.systemUTC());
    }

    static LivePorts.CommentFilter commentFilter(List<String> words, String provider,
                                                 TencentModerationProperties moderation, ObjectMapper objectMapper,
                                                 Clock clock) {
        KeywordCommentFilter wordList = new KeywordCommentFilter(words);
        Predicate<String> chosen = ModeratedTextFilter.choose("live.comments.provider", provider, wordList::blocks,
                moderation, objectMapper, clock);
        return chosen instanceof ModeratedTextFilter moderated ? moderated::test : wordList;
    }
}
