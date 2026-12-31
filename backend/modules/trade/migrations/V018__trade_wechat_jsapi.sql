-- 支持微信小程序 JSAPI 支付（WECHAT_JSAPI）。
ALTER TABLE trade_payment DROP CONSTRAINT trade_payment_channel_check;
ALTER TABLE trade_payment ADD CONSTRAINT trade_payment_channel_check
    CHECK (channel IN ('WECHAT_APP', 'WECHAT_JSAPI'));
