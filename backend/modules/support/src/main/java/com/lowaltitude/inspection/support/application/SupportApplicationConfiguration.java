package com.lowaltitude.inspection.support.application;

import com.lowaltitude.inspection.support.infrastructure.persistence.SupportMapper;
import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Value;
import com.lowaltitude.inspection.identity.domain.IdentityAccountPort;
import com.lowaltitude.inspection.support.infrastructure.persistence.PlatformReceptionMapper;

/** 客服会话和反馈（G1）。机构、显示名、站内信由启动模块接上（SupportPorts）。 */
@Configuration(proxyBeanMethods = false)
@org.springframework.scheduling.annotation.EnableScheduling
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
@MapperScan(basePackageClasses = SupportMapper.class)
public class SupportApplicationConfiguration {

    @Bean
    SupportService supportService(
            SupportMapper mapper,
            SupportPorts.Organizations organizations,
            SupportPorts.Profiles profiles,
            SupportPorts.Notifier notifier,
            SupportPorts.CardTargets cardTargets,
            PlatformReceptionService reception
    ) {
        return new SupportService(mapper, organizations, profiles, notifier, cardTargets, reception,
                java.time.Clock.systemUTC());
    }

    @Bean
    PlatformReceptionService platformReceptionService(PlatformReceptionMapper reception, SupportMapper conversations,
            IdentityAccountPort identities, SupportPorts.Profiles profiles, SupportPorts.Notifier notifier,
            @Value("${support.reception.heartbeat-seconds:15}") int heartbeat,
            @Value("${support.reception.lease-seconds:90}") int lease) {
        return new PlatformReceptionService(reception, conversations, identities, profiles, notifier, heartbeat, lease);
    }

    /** 运营端首页“经营概览”的汇总数（只读）。 */
    @Bean
    SupportOpsStatsService supportOpsStatsService(com.lowaltitude.inspection.support.infrastructure.persistence.SupportOpsStatsMapper mapper) {
        return new SupportOpsStatsService(mapper);
    }
}
