package com.lowaltitude.inspection.content.application;

import com.lowaltitude.inspection.application.city.CityOperationsService;
import com.lowaltitude.inspection.content.application.ops.ContentOpsPorts;
import com.lowaltitude.inspection.identity.domain.IdentityOrganizationPort;
import com.lowaltitude.inspection.ops.CatalogReferenceGuard;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 运营端“发现内容”（S3-1）的作者、城市与关联对象校验。
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class ContentOpsPortsConfiguration {

    @Bean
    ContentOpsPorts.Organizations contentOpsOrganizations(IdentityOrganizationPort organizations) {
        return organizationId -> organizations.findActiveOrganization(organizationId)
                .map(found -> new ContentOpsPorts.Organization(found.organizationId(), found.name(),
                        found.organizationType(), found.listingSuspended()));
    }

    @Bean
    ContentOpsPorts.Cities contentOpsCities(CityOperationsService cities) {
        return cities::cityName;
    }

    @Bean
    ContentOpsPorts.ReferenceTargets contentOpsReferenceTargets(CatalogReferenceGuard guard) {
        return guard::allowsReference;
    }
}
