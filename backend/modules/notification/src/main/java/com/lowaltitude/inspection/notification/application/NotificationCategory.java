package com.lowaltitude.inspection.notification.application;

/** 通知分类。与表上的 CHECK 约束保持一致。 */
public enum NotificationCategory {
    SERVICE_PROGRESS,
    /** 需求与报价（F1）：收到报价、需求关闭。 */
    DEMAND_QUOTE,
    /** 客服消息（G1）：商家、服务商或平台客服在会话里回复了你。每个会话最多一条未读。 */
    CUSTOMER_SERVICE,
    /** 交易物流（R6-5）：商城商品订单已发货、可以自提了、退款已原路退回。 */
    TRADE_LOGISTICS,
    /** 活动提醒（R6-5）：报名成功、报名已退款、到馆预约成功、到馆已改期。 */
    ACTIVITY_REMINDER,
    /** 直播提醒（M20）：设了提醒的直播开始了。直播已于 2026-12-15 删除，不再产生，只留着读旧站内信。 */
    LIVE_REMINDER,
    /**
     * 系统通知（S5-9）：平台运营发给全体或某个城市的公告。账号读站内信时补记成它的一条（同一公告每个账号只记一条），
     * 跳转目标是这份公告。
     */
    SYSTEM_NOTICE,
    PILOT_TASK
}
