package com.lowaltitude.inspection.trade.application;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * 商城订单完成（确认收货、自动确认收货、自提核销）时，告诉关心它的业务模块（S5-5：商品附带的数字课程随即开通）。
 * 在交易模块把订单改成已完成的同一个事务里调用，订单已经锁住；交易模块不依赖任何业务模块。
 * 这是附带的：实现抛异常只记日志，不让收货、核销失败，所以实现要自己保证幂等（同一张单可能因重试再告诉一次）。
 */
public interface TradeOrderCompletionListener {

    /** 新商城订单写完明细后，在下单事务内固化权益。写入失败必须回滚订单。 */
    default void onPlaced(UUID orderId) {
    }

    void onCompleted(CompletedOrder order);

    /**
     * 商城订单的实付全部原路退回了（2026-12-02 起；订单可能已经完成过，比如收货后七天无理由退货）。
     * 在退款服务改订单状态的同一个事务里调用；和 {@link #onCompleted} 一样是附带的，出错只记日志，实现要幂等。
     */
    default void onFullyRefunded(UUID orderId, UUID buyerId, Instant at) {
    }

    /** 完成的商城订单：买家、订单编号和每一行商品。 */
    record CompletedOrder(UUID orderId, String orderNo, UUID buyerId, Instant completedAt, List<CompletedLine> lines) {
    }

    /** 订单行快照：商品、供给（商家 × 规格 × 城市）、商品名和规格名、件数。 */
    record CompletedLine(UUID productId, UUID offerId, String productName, String skuName, int quantity) {
    }
}
