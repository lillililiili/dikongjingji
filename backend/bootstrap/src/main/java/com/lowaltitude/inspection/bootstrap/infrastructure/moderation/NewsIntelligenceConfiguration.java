package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import java.io.IOException;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.content.application.NewsIntelligence;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "content.ai.enabled", havingValue = "true")
class NewsIntelligenceConfiguration {
    @Bean
    @ConditionalOnMissingBean(NewsIntelligence.class)
    NewsIntelligence newsIntelligence(ObjectMapper mapper,
            ObjectProvider<OpsMediaService> media,
            @Value("${content.ai.dashscope-api-key:}") String key) {
        if (key.isBlank()) return null;
        var dash = new DashScopeNewsClient(DashScopeNewsClient.BEIJING, key, mapper, DashScopeNewsClient.REQUEST_TIMEOUT);
        var reviewer = new QwenNewsReview(QwenNewsReview.BEIJING, key, mapper,
                url -> readImage(media.getIfAvailable(), url));
        return new AliyunNewsIntelligence(dash, reviewer);
    }

    static byte[] readImage(OpsMediaService media, String url) {
        if (media == null || url == null || url.isBlank()) return null;
        try {
            if (!media.isUploadedUrl(url, false)) return null;
            var image = media.open(url.substring(url.lastIndexOf('/') + 1));
            try (var stream = image.content().getInputStream()) {
                int limit = Math.toIntExact(OpsMediaService.MAX_IMAGE_BYTES);
                byte[] data = stream.readNBytes(limit + 1);
                return data.length > 0 && data.length <= limit ? data : null;
            }
        } catch (IOException | RuntimeException unavailable) {
            return null;
        }
    }
}
