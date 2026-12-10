package com.lowaltitude.inspection.support.infrastructure.persistence;

import org.apache.ibatis.annotations.Select;

/**
 * 运营端首页“经营概览”（契约 contracts/openapi-ops-dashboard.yaml）里客服的汇总数。只做 COUNT / SUM，不读明细。
 * 时间区间都是 [from, to)。
 */
public interface SupportOpsStatsMapper {

    /** 待处理的举报与反馈。 */
    @Select("""
            SELECT COUNT(*) FROM support_feedback WHERE handle_status = 'PENDING'
            """)
    long pendingFeedback();

    /** 平台客服待回复队列，客服打开会话后，未回复前仍计入。 */
    @Select("SELECT count(*) " + SupportMapper.CONVERSATION_FROM
            + "WHERE c.counterpart_kind = 'PLATFORM' AND c.message_count > 0 AND " + SupportMapper.LAST_FROM_CUSTOMER)
    long conversationsAwaitingReply();

    @Select("SELECT count(*) FROM support_conversation WHERE reception_state = 'ACTIVE' "
            + "AND reception_owner = #{operatorId} AND waiting_since IS NOT NULL")
    long mineAwaitingReply(java.util.UUID operatorId);
}
