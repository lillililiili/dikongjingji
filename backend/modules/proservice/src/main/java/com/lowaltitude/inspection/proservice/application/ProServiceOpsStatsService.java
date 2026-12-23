package com.lowaltitude.inspection.proservice.application;

import java.util.List;

import com.lowaltitude.inspection.identity.domain.OpsOrganizationEntry;
import com.lowaltitude.inspection.identity.domain.OpsStatsExclusion;
import com.lowaltitude.inspection.proservice.infrastructure.persistence.ProServiceOpsStatsMapper;
import org.springframework.transaction.annotation.Transactional;

/** 运营端首页“经营概览”里专业服务的汇总数（口径见契约 contracts/openapi-ops-dashboard.yaml）。 */
public class ProServiceOpsStatsService {

    private final ProServiceOpsStatsMapper mapper;

    public ProServiceOpsStatsService(ProServiceOpsStatsMapper mapper) {
        this.mapper = mapper;
    }

    public record Stats(long services, long pendingProviderProfiles) {
    }

    @Transactional(readOnly = true)
    public List<OpsOrganizationEntry> entries(OpsStatsExclusion excluded) {
        return mapper.entries(excluded);
    }

    public long pendingProviderProfiles() {
        return mapper.pendingProviderProfiles();
    }

    @Transactional(readOnly = true)
    public Stats stats(OpsStatsExclusion excluded) {
        return new Stats(
                mapper.services(excluded),
                pendingProviderProfiles());
    }
}
