package com.lowaltitude.inspection.content.application;

import java.time.Clock;
import java.util.Optional;

import com.lowaltitude.inspection.content.application.ops.ContentOpsPorts;
import com.lowaltitude.inspection.content.application.ops.ContentOpsService;
import com.lowaltitude.inspection.content.infrastructure.ContentWordListFilter;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentNewsMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentOpsMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentProfileMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeSubmissionMapper;
import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 发现页图文内容（H1）、视频（1.2.0）。只读写本模块的表；视频评论要的显示名和举报要记的客服反馈
 * 由启动模块接上（ContentPorts）。
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
@MapperScan(basePackageClasses = ContentMapper.class)
public class ContentApplicationConfiguration {

    @Bean
    ContentProfileService contentProfileService(ContentProfileMapper mapper, ContentPorts.ProfileWriter accounts) {
        return new ContentProfileService(mapper, accounts, new ContentWordListFilter());
    }

    @Bean
    ContentReadService contentReadService(ContentMapper mapper, KnowledgeMapper knowledge, ContentNewsMapper news) {
        return new ContentReadService(mapper, knowledge, news, Clock.systemUTC());
    }

    @Bean
    KnowledgeEngagementService knowledgeEngagementService(KnowledgeMapper mapper) {
        return new KnowledgeEngagementService(mapper, Clock.systemUTC());
    }

    /** 开发用的小词表；接入正式的过滤服务时另给一个 ContentTextFilter 的 bean 即可。 */
    @Bean
    @ConditionalOnMissingBean(ContentTextFilter.class)
    ContentTextFilter contentTextFilter() {
        return new ContentWordListFilter();
    }

    @Bean
    ContentVideoService contentVideoService(
            ContentMapper contentMapper,
            ContentVideoMapper videoMapper,
            ContentPorts.Profiles profiles,
            ContentPorts.Reports reports,
            ContentTextFilter filter
    ) {
        return new ContentVideoService(contentMapper, videoMapper, profiles, reports, filter);
    }

    @Bean
    KnowledgeSubmissionService knowledgeSubmissionService(
            KnowledgeSubmissionMapper mapper, ContentVideoSubmissionMapper submitters, ContentOpsMapper articles,
            ContentOpsPorts.Cities cities, ContentPorts.UploadedMedia media, ContentPorts.Profiles profiles,
            ContentTextFilter filter
    ) {
        return new KnowledgeSubmissionService(mapper, submitters, articles, cities, media, profiles, filter);
    }

    /** 投稿事务只做本地关键词分流。文本和视频等云端检测均由后台任务完成。 */
    @Bean
    ContentVideoSubmissionService contentVideoSubmissionService(
            ContentVideoSubmissionMapper submissionMapper,
            ContentPorts.Profiles profiles,
            ContentPorts.UploadedMedia media,
            Optional<VideoAutoReview> review
    ) {
        return new ContentVideoSubmissionService(submissionMapper, profiles, media, new ContentWordListFilter(),
                Clock.systemUTC(), review.isPresent());
    }

    @Bean(initMethod = "start", destroyMethod = "close")
    ContentVideoAutoReviewWorker videoAutoReviewWorker(ContentVideoSubmissionMapper mapper,
            ContentVideoSubmissionService submissions, Optional<VideoAutoReview> review) {
        return new ContentVideoAutoReviewWorker(mapper, submissions, review, Clock.systemUTC());
    }

    /** S3-1 运营端“发现内容”：机构、城市、商品由启动模块接上（ContentOpsPortsConfiguration）。 */
    @Bean
    ContentOpsService contentOpsService(
            ContentOpsMapper opsMapper,
            ContentNewsMapper news,
            ContentMapper contentMapper,
            ContentOpsPorts.Organizations organizations,
            ContentOpsPorts.Cities cities,
            ContentOpsPorts.ReferenceTargets targets
    ) {
        return new ContentOpsService(opsMapper, contentMapper, news, organizations, cities, targets);
    }
}
