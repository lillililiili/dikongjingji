package com.lowaltitude.inspection.trade.application;

import java.util.UUID;

/**
 * 业务模块接收自己那类订单的付款和关闭（E09，docs/redesign/03-App实现任务计划.md §20.2）。
 * 两个方法都在交易模块改订单状态的同一个事务里调用，交易订单已经锁住：业务模块要锁的行排在它后面。
 * 抛异常会让整个事务回滚（回调回失败，渠道会重发；定时任务下一轮再试），所以预料之中的情况不要抛。
 */
public interface TradeSourceListener {

    /** 订单来源，如 ACTIVITY。 */
    String source();

    /**
     * 订单刚变成已付款（包括关闭之后才到账、重新打开成已付款的）。
     *
     * @return false 表示业务这边收不下（比如报名名额已经释放、场次已经开始），交易模块随即全额原路退款
     */
    boolean onPaid(UUID orderId, UUID sourceRef);

    /** 待付款的订单关闭了（买家取消或超时）。同一张单只会关一次，但实现仍应幂等。 */
    void onClosed(UUID orderId, UUID sourceRef);

    /**
     * 订单的一笔退款到账了（2026-12-02 起）。在退款服务改退款单和订单状态的同一个事务里调用，订单已经锁住。
     * 同一笔退款只会到账一次，但渠道回调和查单可能重放，实现仍应幂等。默认什么都不做。
     */
    default void onRefunded(UUID orderId, UUID sourceRef, Refunded refund) {
    }

    /**
     * 一笔到账的退款。
     *
     * @param fullyRefunded     这笔退完后实付已全部退回，订单已是“已退款”
     * @param goodsRestockable  订单从没发过货、没自提过：全额退回时整单预占可回到可售库存
     * @param restockQuantities 售后退货验收确认完好可入库的件数（offerId → 件数）；非空时按件回补，无需等整单退满
     */
    record Refunded(
            UUID refundId,
            long amountMinor,
            boolean fullyRefunded,
            boolean goodsRestockable,
            java.util.Map<UUID, Integer> restockQuantities,
            java.time.Instant at
    ) {
        public Refunded {
            restockQuantities = restockQuantities == null ? java.util.Map.of() : java.util.Map.copyOf(restockQuantities);
        }

        public Refunded(UUID refundId, long amountMinor, boolean fullyRefunded, boolean goodsRestockable,
                        java.time.Instant at) {
            this(refundId, amountMinor, fullyRefunded, goodsRestockable, java.util.Map.of(), at);
        }
    }
}
