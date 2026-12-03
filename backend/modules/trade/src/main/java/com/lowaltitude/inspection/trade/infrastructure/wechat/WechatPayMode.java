package com.lowaltitude.inspection.trade.infrastructure.wechat;

import java.util.Locale;

/**
 * 微信支付接的是哪种商户模式。两种模式的签名、验签、回调解密完全一样，只是接口路径、请求体和应答里的商户号字段不同。
 *
 * <ul>
 *   <li>{@link #PARTNER}：平台收付通（服务商模式，文档 pay.weixin.qq.com/doc/v3/partner/）。平台持服务商号，
 *       每家商家是二级商户（{@code sub_mchid}），钱直接进各家的商户号。需要微信审核平台资质（EDI 等）。</li>
 *   <li>{@link #DIRECT}：普通商户直连（文档 pay.weixin.qq.com/doc/v3/merchant/）。只有一个商户号，钱全部进它；
 *       用户 2026-12-03 决定：拿到 EDI 以前走客户自营，所有商家的收款账户都登记成这个直连商户号。</li>
 * </ul>
 */
public enum WechatPayMode {
    PARTNER,
    DIRECT;

    /** 配置里的写法不分大小写；空的按 PARTNER（原有部署都是收付通）。 */
    public static WechatPayMode parse(String value) {
        if (value == null || value.isBlank()) {
            return PARTNER;
        }
        try {
            return valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException exception) {
            throw new IllegalStateException("trade.wechat.mode must be PARTNER or DIRECT");
        }
    }
}
