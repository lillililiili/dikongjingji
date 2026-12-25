package com.lowaltitude.inspection.identity.application.presence;

import java.time.Clock;

import com.lowaltitude.inspection.identity.application.OnboardingPorts;
import com.lowaltitude.inspection.identity.application.ProviderStaffService;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProviderStaffMapper;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 装配在线时长采集、独立看板查询与工作台员工账号管理服务（仅在配置了数据源时启用）。
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class PresenceApplicationConfiguration {

    @Bean
    PresenceService presenceService(PresenceMapper mapper, ObjectProvider<Clock> identityClock) {
        return new PresenceService(mapper, identityClock.getIfAvailable(Clock::systemUTC));
    }

    @Bean
    ProviderStaffService providerStaffService(
            ProviderStaffMapper mapper,
            OnboardingPorts.PasswordHasher hasher,
            PresenceService presenceService,
            ObjectProvider<Clock> identityClock
    ) {
        return new ProviderStaffService(
                mapper,
                hasher,
                userId -> presenceService.closeSessionsOnRevoke(userId, null),
                identityClock.getIfAvailable(Clock::systemUTC));
    }

    @Bean
    OnlineDurationQueryService onlineDurationQueryService(
            PresenceMapper mapper,
            OnboardingPorts.Cities cities,
            ProviderStaffService providerStaffService,
            ObjectProvider<Clock> identityClock
    ) {
        return new OnlineDurationQueryService(
                mapper,
                cities,
                providerStaffService,
                identityClock.getIfAvailable(Clock::systemUTC));
    }
}
