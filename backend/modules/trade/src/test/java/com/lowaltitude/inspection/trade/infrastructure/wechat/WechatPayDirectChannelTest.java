package com.lowaltitude.inspection.trade.infrastructure.wechat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.trade.application.PaymentChannel;
import com.lowaltitude.inspection.trade.application.PaymentChannel.AppPayParams;
import com.lowaltitude.inspection.trade.application.PaymentChannel.ChannelNotification;
import com.lowaltitude.inspection.trade.application.PaymentChannel.PaymentNotification;
import com.lowaltitude.inspection.trade.application.PaymentChannel.PaymentQuery;
import com.lowaltitude.inspection.trade.application.PaymentChannel.PaymentState;
import com.lowaltitude.inspection.trade.application.PaymentChannel.PrepayRequest;
import com.lowaltitude.inspection.trade.application.PaymentChannel.RefundAccepted;
import com.lowaltitude.inspection.trade.application.PaymentChannel.RefundNotification;
import com.lowaltitude.inspection.trade.application.PaymentChannel.RefundQuery;
import com.lowaltitude.inspection.trade.application.PaymentChannel.RefundRequest;
import com.lowaltitude.inspection.trade.application.PaymentChannel.RefundState;
import org.junit.jupiter.api.Test;

/**
 * 普通商户直连模式（{@link WechatPayMode#DIRECT}）：接口路径、请求体和应答字段按 pay.weixin.qq.com/doc/v3/merchant/，
 * 签名、验签、解密和收付通一样（那些在 {@link WechatPayChannelTest} 里测过，这里只测两种模式不同的地方）。
 * 直连没有子商户：收款商户号参数必须等于直连商户号本身，应答翻译时服务商号和子商户号都填 mchid。
 */
class WechatPayDirectChannelTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String MCHID = FakeWechatPay.SP_MCHID;
    private static final String APPID = FakeWechatPay.SP_APPID;
    private static final String OUT_TRADE_NO = "P2026120300000001A1";
    private static final String OUT_REFUND_NO = "R2026120300000001A1";
    private static final Instant PAY_BEFORE = Instant.parse("2026-12-03T02:30:00Z");
    private static final LocalDate BILL_DATE = LocalDate.parse("2026-12-02");

    private final FakeWechatPay wechat = new FakeWechatPay();
    private final WechatPayChannel channel = wechat.directChannel();

    private static PrepayRequest prepay(String merchant) {
        return new PrepayRequest(merchant, OUT_TRADE_NO, "示例机器人商家-编程机器人套装", 276000, PAY_BEFORE);
    }

    private static RefundRequest refund(String merchant) {
        return new RefundRequest(merchant, OUT_TRADE_NO, OUT_REFUND_NO, 138000, 276000, "买家取消订单");
    }

    private static JsonNode json(String body) throws IOException {
        return JSON.readTree(body);
    }

    // ---- 下单与调起 ----

    @Test
    void appPrepayUsesTheDirectPathAndBody() throws IOException {
        wechat.replySigned(200, "{\"prepay_id\":\"wx03112221580621e9b071c00d9e093b0000\"}");

        String prepayId = channel.createAppPayment(prepay(MCHID));

        assertThat(prepayId).isEqualTo("wx03112221580621e9b071c00d9e093b0000");
        WechatPayTransport.Request request = wechat.lastRequest();
        assertThat(request.method()).isEqualTo("POST");
        assertThat(request.uri().toString()).isEqualTo("https://api.mch.weixin.qq.com/v3/pay/transactions/app");
        assertThat(FakeWechatPay.checkAuthorization(request)).containsEntry("mchid", MCHID);

        JsonNode body = json(request.body());
        assertThat(body.get("appid").asText()).isEqualTo(APPID);
        assertThat(body.get("mchid").asText()).isEqualTo(MCHID);
        assertThat(body.get("description").asText()).isEqualTo("示例机器人商家-编程机器人套装");
        assertThat(body.get("out_trade_no").asText()).isEqualTo(OUT_TRADE_NO);
        assertThat(body.get("time_expire").asText()).isEqualTo("2026-12-03T10:30:00+08:00");
        assertThat(body.get("notify_url").asText())
                .isEqualTo("https://pay.example.test/api/v1/trade/channels/wechat/notifications");
        assertThat(body.get("amount").get("total").asLong()).isEqualTo(276000);
        assertThat(body.get("amount").get("currency").asText()).isEqualTo("CNY");
        // 直连不带服务商字段，也不带分账标记。
        assertThat(body.has("sp_appid")).isFalse();
        assertThat(body.has("sp_mchid")).isFalse();
        assertThat(body.has("sub_mchid")).isFalse();
        assertThat(body.has("settle_info")).isFalse();
        assertThat(body.size()).isEqualTo(7);
    }

    @Test
    void aMerchantOtherThanTheDirectOneIsRefusedBeforeAnythingIsSent() {
        assertThatThrownBy(() -> channel.createAppPayment(prepay("1900000101")))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("direct");
        assertThatThrownBy(() -> channel.queryPayment("1900000101", OUT_TRADE_NO)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> channel.closePayment("1900000101", OUT_TRADE_NO)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> channel.applyRefund(refund("1900000101"))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> channel.queryRefund("1900000101", OUT_REFUND_NO)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> channel.tradeBill("1900000101", BILL_DATE)).isInstanceOf(IllegalArgumentException.class);
        assertThat(wechat.requests).isEmpty();
    }

    @Test
    void appPayParamsUseTheDirectMerchantAsPartner() {
        AppPayParams params = channel.appPayParams("wx03112221580621e9b071c00d9e093b0000");

        assertThat(params.appId()).isEqualTo(APPID);
        assertThat(params.partnerId()).isEqualTo(MCHID);
        assertThat(params.packageValue()).isEqualTo("Sign=WXPay");
        String message = params.appId() + "\n" + params.timeStamp() + "\n" + params.nonceStr() + "\n" + params.prepayId() + "\n";
        assertThat(FakeWechatPay.verify(FakeWechatPay.MERCHANT.getPublic(), message, params.sign())).isTrue();
    }

    @Test
    void jsapiPrepayUsesTheDirectPathWithOpenIdAndSignsMiniProgramParams() throws IOException {
        wechat.replySigned(200, "{\"prepay_id\":\"wx03112221580621e9b071c00d9e093b0001\"}");

        String prepayId = channel.createJsapiPayment(new PaymentChannel.JsapiPrepayRequest(
                MCHID, OUT_TRADE_NO, "示例机器人商家-编程机器人套装", 276000, PAY_BEFORE, "oUpF8uMuAJO_M2pxb1Q9zNjWeS6o"));

        assertThat(prepayId).isEqualTo("wx03112221580621e9b071c00d9e093b0001");
        WechatPayTransport.Request request = wechat.lastRequest();
        assertThat(request.method()).isEqualTo("POST");
        assertThat(request.uri().toString()).isEqualTo("https://api.mch.weixin.qq.com/v3/pay/transactions/jsapi");
        JsonNode body = json(request.body());
        assertThat(body.get("appid").asText()).isEqualTo(APPID);
        assertThat(body.get("mchid").asText()).isEqualTo(MCHID);
        assertThat(body.get("payer").get("openid").asText()).isEqualTo("oUpF8uMuAJO_M2pxb1Q9zNjWeS6o");
        assertThat(body.has("settle_info")).isFalse();

        PaymentChannel.JsapiPayParams params = channel.jsapiPayParams(prepayId);
        assertThat(params.packageValue()).isEqualTo("prepay_id=" + prepayId);
        assertThat(params.signType()).isEqualTo("RSA");
        String message = APPID + "\n" + params.timeStamp() + "\n" + params.nonceStr() + "\n" + params.packageValue() + "\n";
        assertThat(FakeWechatPay.verify(FakeWechatPay.MERCHANT.getPublic(), message, params.paySign())).isTrue();
    }

    @Test
    void partnerJsapiPrepayUsesPartnerPathAndSpOpenId() throws IOException {
        WechatPayChannel partner = wechat.channel();
        wechat.replySigned(200, "{\"prepay_id\":\"wx03112221580621e9b071c00d9e093b0002\"}");

        String prepayId = partner.createJsapiPayment(new PaymentChannel.JsapiPrepayRequest(
                FakeWechatPay.SUB_MCHID, OUT_TRADE_NO, "示例机器人商家-编程机器人套装", 276000, PAY_BEFORE, "oPartnerOpenId"));

        assertThat(prepayId).isEqualTo("wx03112221580621e9b071c00d9e093b0002");
        WechatPayTransport.Request request = wechat.lastRequest();
        assertThat(request.uri().toString()).isEqualTo("https://api.mch.weixin.qq.com/v3/pay/partner/transactions/jsapi");
        JsonNode body = json(request.body());
        assertThat(body.get("sp_appid").asText()).isEqualTo(APPID);
        assertThat(body.get("sp_mchid").asText()).isEqualTo(MCHID);
        assertThat(body.get("sub_mchid").asText()).isEqualTo(FakeWechatPay.SUB_MCHID);
        assertThat(body.get("payer").get("sp_openid").asText()).isEqualTo("oPartnerOpenId");
        assertThat(body.get("settle_info").get("profit_sharing").asBoolean()).isFalse();
    }

    // ---- 查单与关单 ----

    @Test
    void queryUsesTheDirectPathAndReadsMchidAsBothMerchantIds() {
        wechat.replySigned(200, """
                {"appid":"wxd678efh567hg6787","mchid":"1900000001","out_trade_no":"P2026120300000001A1",
                 "transaction_id":"4200000985202612031234567890","trade_type":"APP","trade_state":"SUCCESS",
                 "trade_state_desc":"支付成功","bank_type":"CMC","success_time":"2026-12-03T10:05:12+08:00",
                 "payer":{"openid":"oUpF8uMuAJO_M2pxb1Q9zNjWeS6o"},
                 "amount":{"total":276000,"payer_total":276000,"currency":"CNY","payer_currency":"CNY"}}""");

        PaymentQuery query = channel.queryPayment(MCHID, OUT_TRADE_NO);

        WechatPayTransport.Request request = wechat.lastRequest();
        assertThat(request.method()).isEqualTo("GET");
        assertThat(request.uri().toString())
                .isEqualTo("https://api.mch.weixin.qq.com/v3/pay/transactions/out-trade-no/" + OUT_TRADE_NO + "?mchid=" + MCHID);
        FakeWechatPay.checkAuthorization(request);
        assertThat(query.state()).isEqualTo(PaymentState.SUCCESS);
        assertThat(query.spMchid()).isEqualTo(MCHID);
        assertThat(query.subMchid()).isEqualTo(MCHID);
        assertThat(query.transactionId()).isEqualTo("4200000985202612031234567890");
        assertThat(query.totalMinor()).isEqualTo(276000);
        assertThat(query.succeededAt()).isEqualTo(Instant.parse("2026-12-03T02:05:12Z"));
    }

    @Test
    void anOrderWechatDoesNotKnowIsNotFoundWithTheDirectMerchant() {
        wechat.replySigned(404, "{\"code\":\"ORDER_NOT_EXIST\",\"message\":\"订单不存在\"}");

        PaymentQuery query = channel.queryPayment(MCHID, OUT_TRADE_NO);

        assertThat(query.state()).isEqualTo(PaymentState.NOT_FOUND);
        assertThat(query.spMchid()).isEqualTo(MCHID);
        assertThat(query.subMchid()).isEqualTo(MCHID);
    }

    @Test
    void closePostsOnlyTheMchid() throws IOException {
        wechat.replySigned(204, "");

        channel.closePayment(MCHID, OUT_TRADE_NO);

        WechatPayTransport.Request request = wechat.lastRequest();
        assertThat(request.uri().toString())
                .isEqualTo("https://api.mch.weixin.qq.com/v3/pay/transactions/out-trade-no/" + OUT_TRADE_NO + "/close");
        assertThat(json(request.body())).isEqualTo(json("{\"mchid\":\"" + MCHID + "\"}"));
    }

    // ---- 退款 ----

    @Test
    void refundApplyPostsToTheDomesticRefundsPathWithoutServiceProviderFields() throws IOException {
        wechat.replySigned(200, """
                {"refund_id":"50000000382026120309732678859","out_refund_no":"R2026120300000001A1",
                 "transaction_id":"4200000985202612031234567890","out_trade_no":"P2026120300000001A1",
                 "channel":"ORIGINAL","user_received_account":"支付用户零钱","create_time":"2026-12-03T10:20:00+08:00",
                 "status":"PROCESSING","funds_account":"AVAILABLE",
                 "amount":{"total":276000,"refund":138000,"payer_total":276000,"payer_refund":138000,"currency":"CNY"}}""");

        RefundAccepted accepted = channel.applyRefund(refund(MCHID));

        WechatPayTransport.Request request = wechat.lastRequest();
        assertThat(request.method()).isEqualTo("POST");
        assertThat(request.uri().toString()).isEqualTo("https://api.mch.weixin.qq.com/v3/refund/domestic/refunds");
        JsonNode body = json(request.body());
        assertThat(body.get("out_trade_no").asText()).isEqualTo(OUT_TRADE_NO);
        assertThat(body.get("out_refund_no").asText()).isEqualTo(OUT_REFUND_NO);
        assertThat(body.get("reason").asText()).isEqualTo("买家取消订单");
        assertThat(body.get("notify_url").asText()).isEqualTo("https://pay.example.test/api/v1/trade/channels/wechat/notifications");
        assertThat(body.get("amount").get("refund").asLong()).isEqualTo(138000);
        assertThat(body.get("amount").get("total").asLong()).isEqualTo(276000);
        assertThat(body.get("amount").get("currency").asText()).isEqualTo("CNY");
        assertThat(body.has("sub_mchid")).isFalse();
        assertThat(body.has("sp_appid")).isFalse();
        assertThat(body.size()).isEqualTo(5);

        assertThat(accepted.refundId()).isEqualTo("50000000382026120309732678859");
        assertThat(accepted.refundMinor()).isEqualTo(138000);
        assertThat(accepted.acceptedAt()).isEqualTo(Instant.parse("2026-12-03T02:20:00Z"));
    }

    @Test
    void refundQueryGetsTheDomesticRefundByOutRefundNo() {
        wechat.replySigned(200, """
                {"refund_id":"50000000382026120309732678859","out_refund_no":"R2026120300000001A1",
                 "transaction_id":"4200000985202612031234567890","out_trade_no":"P2026120300000001A1",
                 "channel":"ORIGINAL","user_received_account":"支付用户零钱","success_time":"2026-12-03T10:21:00+08:00",
                 "create_time":"2026-12-03T10:20:00+08:00","status":"SUCCESS","funds_account":"AVAILABLE",
                 "amount":{"total":276000,"refund":138000,"payer_total":276000,"payer_refund":138000,"currency":"CNY"}}""");

        RefundQuery query = channel.queryRefund(MCHID, OUT_REFUND_NO);

        WechatPayTransport.Request request = wechat.lastRequest();
        assertThat(request.method()).isEqualTo("GET");
        assertThat(request.uri().toString()).isEqualTo("https://api.mch.weixin.qq.com/v3/refund/domestic/refunds/" + OUT_REFUND_NO);
        assertThat(request.uri().getRawQuery()).isNull();
        assertThat(query.state()).isEqualTo(RefundState.SUCCESS);
        assertThat(query.subMchid()).isEqualTo(MCHID);
        assertThat(query.outTradeNo()).isEqualTo(OUT_TRADE_NO);
        assertThat(query.refundMinor()).isEqualTo(138000);
        assertThat(query.totalMinor()).isEqualTo(276000);
        assertThat(query.succeededAt()).isEqualTo(Instant.parse("2026-12-03T02:21:00Z"));

        wechat.replySigned(404, "{\"code\":\"RESOURCE_NOT_EXISTS\",\"message\":\"退款单不存在\"}");
        assertThat(channel.queryRefund(MCHID, OUT_REFUND_NO).state()).isEqualTo(RefundState.NOT_FOUND);
    }

    // ---- 回调 ----

    private static final String PAID = """
            {"appid":"wxd678efh567hg6787","mchid":"1900000001","out_trade_no":"P2026120300000001A1",
             "transaction_id":"4200000985202612031234567890","trade_type":"APP","trade_state":"SUCCESS",
             "trade_state_desc":"支付成功","bank_type":"CMC","success_time":"2026-12-03T10:05:12+08:00",
             "payer":{"openid":"oUpF8uMuAJO_M2pxb1Q9zNjWeS6o"},
             "amount":{"total":276000,"payer_total":276000,"currency":"CNY","payer_currency":"CNY"}}""";

    private static final String REFUNDED = """
            {"mchid":"1900000001","out_trade_no":"P2026120300000001A1","transaction_id":"4200000985202612031234567890",
             "out_refund_no":"R2026120300000001A1","refund_id":"50000000382026120309732678859","refund_status":"SUCCESS",
             "success_time":"2026-12-03T10:21:00+08:00","user_received_account":"支付用户零钱",
             "amount":{"total":276000,"refund":138000,"payer_total":276000,"payer_refund":138000}}""";

    @Test
    void aDirectPaymentNotificationFillsBothMerchantIdsFromMchid() {
        FakeWechatPay.Notification notification = FakeWechatPay.notification("EV-D-1", "TRANSACTION.SUCCESS", "transaction", PAID);

        ChannelNotification parsed = channel.parseNotification(notification.headers(), notification.body());

        assertThat(parsed).isInstanceOfSatisfying(PaymentNotification.class, payment -> {
            assertThat(payment.payment().state()).isEqualTo(PaymentState.SUCCESS);
            assertThat(payment.payment().spMchid()).isEqualTo(MCHID);
            assertThat(payment.payment().subMchid()).isEqualTo(MCHID);
            assertThat(payment.payment().outTradeNo()).isEqualTo(OUT_TRADE_NO);
            assertThat(payment.payment().totalMinor()).isEqualTo(276000);
        });
    }

    @Test
    void aDirectRefundNotificationTakesTheMerchantFromMchid() {
        FakeWechatPay.Notification notification = FakeWechatPay.notification("EV-D-2", "REFUND.SUCCESS", "refund", REFUNDED);

        ChannelNotification parsed = channel.parseNotification(notification.headers(), notification.body());

        assertThat(parsed).isInstanceOfSatisfying(RefundNotification.class, refund -> {
            assertThat(refund.refund().state()).isEqualTo(RefundState.SUCCESS);
            assertThat(refund.refund().subMchid()).isEqualTo(MCHID);
            assertThat(refund.refund().outRefundNo()).isEqualTo(OUT_REFUND_NO);
            assertThat(refund.refund().refundMinor()).isEqualTo(138000);
        });
    }

    // 收付通格式的回调发到直连渠道：没有 mchid，商户号为空，支付服务核对时会对不上，不会推进订单。
    @Test
    void aPartnerShapedNotificationHasNoMerchantInDirectMode() {
        String partnerPaid = PAID.replace("\"appid\":\"wxd678efh567hg6787\",\"mchid\":\"1900000001\"",
                "\"sp_appid\":\"wxd678efh567hg6787\",\"sp_mchid\":\"1900000001\",\"sub_mchid\":\"1900000101\"");
        FakeWechatPay.Notification notification = FakeWechatPay.notification("EV-D-3", "TRANSACTION.SUCCESS", "transaction", partnerPaid);

        PaymentNotification parsed = (PaymentNotification) channel.parseNotification(notification.headers(), notification.body());

        assertThat(parsed.payment().spMchid()).isNull();
        assertThat(parsed.payment().subMchid()).isNull();
    }

    // ---- 账单 ----

    private static String directBill() {
        Map<String, String> payment = WechatPayBillParserTest.payment();
        payment.put("商户号", MCHID);
        payment.put("特约商户号", "0");
        Map<String, String> refund = WechatPayBillParserTest.refund();
        refund.put("商户号", MCHID);
        refund.put("特约商户号", "0");
        return WechatPayBillParserTest.bill(WechatPayBillParserTest.HEADER, List.of(payment, refund),
                WechatPayBillParserTest.summary("2", "2760.00", "1380.00"));
    }

    @Test
    void theBillIsAppliedForWithoutASubMerchantAndLinesCarryTheMerchantColumn() {
        byte[] raw = directBill().getBytes(java.nio.charset.StandardCharsets.UTF_8);
        String download = "https://api.mch.weixin.qq.com/v3/billdownload/file?token=abc&tartype=";
        wechat.replyBillApplication(FakeWechatPay.sha1(raw), download);
        wechat.replyFile(200, raw);

        PaymentChannel.TradeBill bill = channel.tradeBill(MCHID, BILL_DATE);

        assertThat(wechat.requests.get(0).uri().toString())
                .isEqualTo("https://api.mch.weixin.qq.com/v3/bill/tradebill?bill_date=2026-12-02&bill_type=ALL");
        assertThat(bill.subMchid()).isEqualTo(MCHID);
        assertThat(bill.lines()).hasSize(2);
        assertThat(bill.lines()).extracting(PaymentChannel.BillLine::subMchid).containsOnly(MCHID);
        assertThat(bill.lines()).extracting(PaymentChannel.BillLine::kind)
                .containsExactly(PaymentChannel.BillLineKind.PAYMENT, PaymentChannel.BillLineKind.REFUND);
    }

    @Test
    void thePartnerParserStillReadsTheSubMerchantColumn() {
        List<PaymentChannel.BillLine> partner = WechatPayBillParser.parse(WechatPayBillParserTest.standardBill(), false);
        List<PaymentChannel.BillLine> direct = WechatPayBillParser.parse(WechatPayBillParserTest.standardBill(), true);

        assertThat(partner).extracting(PaymentChannel.BillLine::subMchid).containsOnly(WechatPayBillParserTest.SUB_MCHID);
        assertThat(direct).extracting(PaymentChannel.BillLine::subMchid).containsOnly("1900000001");
    }

    // ---- 配置 ----

    @Test
    void settingsDefaultToPartnerAndParseTheModeCaseInsensitively() {
        assertThat(FakeWechatPay.settings().mode()).isEqualTo(WechatPayMode.PARTNER);
        assertThat(new WechatPaySettings(null, FakeWechatPay.settings().paymentNotifyUrl(),
                FakeWechatPay.settings().refundNotifyUrl(), null, null).mode()).isEqualTo(WechatPayMode.PARTNER);
        assertThat(WechatPayMode.parse(null)).isEqualTo(WechatPayMode.PARTNER);
        assertThat(WechatPayMode.parse(" direct ")).isEqualTo(WechatPayMode.DIRECT);
        assertThat(WechatPayMode.parse("Partner")).isEqualTo(WechatPayMode.PARTNER);
        assertThatThrownBy(() -> WechatPayMode.parse("ecommerce")).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("trade.wechat.mode");
    }
}
