package com.lowaltitude.inspection.mall.application;

import java.util.List;

import com.lowaltitude.inspection.identity.domain.OpsOrganizationEntry;
import com.lowaltitude.inspection.identity.domain.OpsStatsExclusion;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallOpsStatsMapper;
import org.springframework.transaction.annotation.Transactional;

/** 运营端首页“经营概览”里商城的汇总数（口径见契约 contracts/openapi-ops-dashboard.yaml）。 */
public class MallOpsStatsService {

    private final MallOpsStatsMapper mapper;

    public MallOpsStatsService(MallOpsStatsMapper mapper) {
        this.mapper = mapper;
    }

    public record Stats(long products, long sellingMerchants, long pendingMerchantProfiles) {
    }

    @Transactional(readOnly = true)
    public List<OpsOrganizationEntry> entries(OpsStatsExclusion excluded) {
        return mapper.entries(excluded);
    }

    public long pendingMerchantProfiles() {
        return mapper.pendingMerchantProfiles();
    }

    @Transactional(readOnly = true)
    public Stats stats(OpsStatsExclusion excluded) {
        return new Stats(
                mapper.products(excluded),
                mapper.sellingMerchants(excluded),
                pendingMerchantProfiles());
    }
}
