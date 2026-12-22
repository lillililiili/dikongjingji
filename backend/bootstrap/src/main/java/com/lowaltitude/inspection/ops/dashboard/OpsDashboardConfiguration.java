package com.lowaltitude.inspection.ops.dashboard;

import java.time.Clock;

import com.lowaltitude.inspection.activity.application.ActivityOpsStatsService;
import com.lowaltitude.inspection.application.city.CityOperationsService;
import com.lowaltitude.inspection.application.reservation.InspectionOpsStatsService;
import com.lowaltitude.inspection.content.application.ContentVideoSubmissionService;
import com.lowaltitude.inspection.content.application.KnowledgeSubmissionService;
import com.lowaltitude.inspection.course.application.CourseOpsStatsService;
import com.lowaltitude.inspection.demand.infrastructure.persistence.DemandProviderPendingMapper;
import com.lowaltitude.inspection.experience.application.ExperienceOpsStatsService;
import com.lowaltitude.inspection.identity.application.account.OpsIdentityStatsService;
import com.lowaltitude.inspection.identity.application.account.OpsStatsExclusionService;
import com.lowaltitude.inspection.infrastructure.persistence.InspectionProviderPendingMapper;
import com.lowaltitude.inspection.mall.application.MallOpsStatsService;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallProviderPendingMapper;
import com.lowaltitude.inspection.proservice.application.ProServiceOpsStatsService;
import com.lowaltitude.inspection.rental.infrastructure.persistence.RentalProviderPendingMapper;
import com.lowaltitude.inspection.serviceorder.infrastructure.persistence.ServiceOrderProviderPendingMapper;
import com.lowaltitude.inspection.support.application.SupportOpsStatsService;
import com.lowaltitude.inspection.trade.application.OpsTradeStatsService;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeProviderPendingMapper;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class OpsDashboardConfiguration {

    @Bean
    OpsDashboardService opsDashboardService(OpsStatsExclusionService exclusions, OpsIdentityStatsService identity,
                                            OpsTradeStatsService trade, MallOpsStatsService mall,
                                            InspectionOpsStatsService inspection,
                                            ProServiceOpsStatsService proService, ActivityOpsStatsService activity,
                                            ExperienceOpsStatsService experience, CourseOpsStatsService course,
                                            SupportOpsStatsService support, KnowledgeSubmissionService knowledge,
                                            ContentVideoSubmissionService video, CityOperationsService cities) {
        return new OpsDashboardService(exclusions, identity, trade, mall, inspection, proService, activity,
                experience, course, support, knowledge, video, cities, Clock.systemUTC());
    }

    @Bean
    ProviderWorkbenchPendingService providerWorkbenchPendingService(
            TradeProviderPendingMapper trade,
            MallProviderPendingMapper mall,
            RentalProviderPendingMapper rental,
            InspectionProviderPendingMapper inspection,
            ServiceOrderProviderPendingMapper serviceOrders,
            DemandProviderPendingMapper demands
    ) {
        return new ProviderWorkbenchPendingService(trade, mall, rental, inspection, serviceOrders, demands,
                Clock.systemUTC());
    }
}
