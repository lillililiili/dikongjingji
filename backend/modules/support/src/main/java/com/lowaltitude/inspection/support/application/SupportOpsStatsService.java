package com.lowaltitude.inspection.support.application;

import com.lowaltitude.inspection.support.infrastructure.persistence.SupportOpsStatsMapper;
import org.springframework.transaction.annotation.Transactional;

/** 运营端首页“经营概览”里客服的汇总数（口径见契约 contracts/openapi-ops-dashboard.yaml）。 */
public class SupportOpsStatsService {

    private final SupportOpsStatsMapper mapper;

    public SupportOpsStatsService(SupportOpsStatsMapper mapper) {
        this.mapper = mapper;
    }

    public record Stats(long pendingFeedback, long conversationsAwaitingReply) {
    }

    public long pendingFeedback() {
        return mapper.pendingFeedback();
    }

    @Transactional(readOnly = true)
    public Stats stats() {
        return new Stats(
                pendingFeedback(),
                mapper.conversationsAwaitingReply());
    }

    @Transactional(readOnly = true)
    public Stats stats(java.util.UUID operatorId) {
        return new Stats(pendingFeedback(), mapper.mineAwaitingReply(operatorId));
    }
}
