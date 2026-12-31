package com.lowaltitude.inspection.trade.application;

/**
 * 微信小程序登录凭证（wx.login 的 code）换取用户 openid。
 * 实现方在调用微信接口失败或配置缺失时抛出 {@link TradeException}（CHANNEL_UNAVAILABLE 或 ORDER_STATE_INVALID / IllegalArgumentException）。
 */
@FunctionalInterface
public interface WechatMiniAppOpenIdResolver {

    String resolveOpenId(String loginCode);

    static WechatMiniAppOpenIdResolver unavailable() {
        return loginCode -> {
            throw new TradeException(TradeException.Error.CHANNEL_UNAVAILABLE);
        };
    }
}
