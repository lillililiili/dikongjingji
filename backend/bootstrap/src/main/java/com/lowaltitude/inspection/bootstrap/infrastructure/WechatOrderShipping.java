package com.lowaltitude.inspection.bootstrap.infrastructure;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.lowaltitude.inspection.bootstrap.security.WechatMiniAppClient;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Carrier;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeWechatShippingMapper.Task;

/** 微信订单发货管理。每次先查微信侧状态，处理上传已成功但本地未收到应答的情况。 */
final class WechatOrderShipping {
    private static final String ORDER = "/wxa/sec/order/";
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSSXXX")
            .withZone(ZoneOffset.ofHours(8));
    private final WechatMiniAppClient client;
    private final Clock clock;
    private Map<Carrier, String> companies = Map.of();
    private Instant expires = Instant.MIN;

    WechatOrderShipping(WechatMiniAppClient client, Clock clock) {
        this.client = client;
        this.clock = clock;
    }

    boolean managed(String appId) {
        JsonNode response = post(ORDER + "is_trade_managed", Map.of("appid", appId));
        if (!response.path("is_trade_managed").isBoolean()) throw new Failure("INVALID_RESPONSE", true);
        return response.path("is_trade_managed").asBoolean();
    }

    String upload(Task task) {
        if ("REFUNDED".equals(task.status())) return "REFUNDED";
        if (!"SHIPPED".equals(task.status()) && !"COMPLETED".equals(task.status())) {
            throw new Failure("CHECK_ORDER_STATUS", true);
        }
        JsonNode order = post(ORDER + "get_order", Map.of("transaction_id", task.transactionId())).path("order");
        if (!task.transactionId().equals(order.path("transaction_id").asText())
                || !task.outTradeNo().equals(order.path("merchant_trade_no").asText())) {
            throw new Failure("ORDER_MISMATCH", false);
        }
        int state = order.path("order_state").asInt();
        if (state == 5) return "REFUNDED";
        if (state >= 2 && state <= 4) {
            JsonNode shipping = order.path("shipping");
            JsonNode parcels = shipping.path("shipping_list");
            boolean same = "PICKUP".equals(task.mode()) ? shipping.path("logistics_type").asInt() == 4
                    : shipping.path("logistics_type").asInt() == 1 && parcels.size() == 1
                    && parcels.path(0).path("tracking_no").asText().equals(task.tracking())
                    && parcels.path(0).path("express_company").asText().equals(company(task.carrier()));
            if (!same || !shipping.path("finish_shipping").asBoolean()) {
                throw new Failure("CHECK_REMOTE_SHIPPING", false);
            }
            return "ALREADY_UPLOADED";
        }
        if (state != 1) throw new Failure("UNKNOWN_STATE", true);
        String payer = order.path("openid").asText("");
        if (payer.isBlank() || payer.length() > 128) throw new Failure("MISSING_PAYER", true);
        if (task.items() == null || task.items().isBlank()) throw new Failure("MISSING_ITEMS", false);
        Map<String, Object> parcel = new HashMap<>();
        parcel.put("item_desc", task.items());
        boolean express = "EXPRESS".equals(task.mode());
        if (express) {
            if (task.tracking() == null || task.tracking().isBlank()) throw new Failure("MISSING_TRACKING", false);
            String id = company(task.carrier());
            parcel.put("express_company", id);
            parcel.put("tracking_no", task.tracking());
            if (Carrier.find(task.carrier()) == Carrier.SF) {
                if (task.phoneSuffix() == null || !task.phoneSuffix().matches("[0-9]{4}")) {
                    throw new Failure("MISSING_CONTACT", false);
                }
                parcel.put("contact", Map.of("receiver_contact", "****" + task.phoneSuffix()));
            }
        } else if (!"PICKUP".equals(task.mode())) {
            throw new Failure("UNSUPPORTED_MODE", false);
        }
        post(ORDER + "upload_shipping_info", Map.of(
                "order_key", Map.of("order_number_type", 2, "transaction_id", task.transactionId()),
                "delivery_mode", 1, "logistics_type", express ? 1 : 4,
                "shipping_list", List.of(parcel), "upload_time", TIME.format(clock.instant()),
                "payer", Map.of("openid", payer)));
        return "UPLOADED";
    }

    // 微信编码不同于快递100。按已知别名匹配微信运力表，未知或歧义项留给运营核对。
    private String company(String name) {
        Carrier carrier = Carrier.find(name);
        if (carrier == null) throw new Failure("UNKNOWN_CARRIER", false);
        if (!clock.instant().isBefore(expires)) {
            JsonNode list = post("/cgi-bin/express/delivery/open_msg/get_delivery_list", Map.of()).path("delivery_list");
            if (!list.isArray() || list.isEmpty()) throw new Failure("INVALID_CARRIERS", true);
            Map<Carrier, String> ids = new HashMap<>();
            for (JsonNode row : list) {
                Carrier entry = Carrier.find(row.path("delivery_name").asText());
                String id = row.path("delivery_id").asText("");
                if (entry != null && !id.isBlank()) ids.merge(entry, id, (x, y) -> x.equals(y) ? x : "");
            }
            companies = Map.copyOf(ids);
            expires = clock.instant().plusSeconds(86400);
        }
        String id = companies.get(carrier);
        if (id == null || id.isBlank()) throw new Failure("CHECK_CARRIER", false);
        return id;
    }

    private JsonNode post(String path, Map<String, ?> body) {
        JsonNode response = client.post(path, body);
        if (!response.path("errcode").isIntegralNumber()) throw new Failure("INVALID_RESPONSE", true);
        int code = response.path("errcode").intValue();
        if (code != 0) throw new Failure("WX_" + code, true);
        return response;
    }

    static final class Failure extends RuntimeException {
        final boolean retry;
        Failure(String code, boolean retry) {
            super(code);
            this.retry = retry;
        }
    }
}
