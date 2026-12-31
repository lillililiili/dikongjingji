package com.lowaltitude.inspection.bootstrap.infrastructure;

import java.net.InetSocketAddress;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.security.WechatMiniAppClient;
import com.lowaltitude.inspection.bootstrap.security.WechatMiniAppProperties;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeWechatShippingMapper;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeWechatShippingMapper.Task;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class WechatOrderShippingTest {
    private final ObjectMapper json = new ObjectMapper();
    private Task pending;
    private String result;
    private Instant retryAt;
    private int claims;
    private final TradeWechatShippingMapper queue = new TradeWechatShippingMapper() {
        public void enqueue(UUID id) { throw new AssertionError(); }
        public Task claim() { claims++; return pending; }
        public void finish(Task task, String code, Instant retry) {
            assertThat(task).isSameAs(pending);
            result = code;
            retryAt = retry;
        }
    };
    private final List<JsonNode> uploads = new java.util.concurrent.CopyOnWriteArrayList<>();
    private final List<String> calls = new java.util.concurrent.CopyOnWriteArrayList<>();
    private HttpServer server;
    private TradeWechatShippingJob job;
    private WechatMiniAppProperties mini;
    private WechatMiniAppClient client;
    private volatile boolean managed = true;
    private volatile int state = 1;
    private volatile String transactionId = "wx1";
    private volatile int uploadCode;
    private volatile boolean expired;
    private volatile boolean disconnect;

    @BeforeEach
    void setup() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            calls.add(path);
            JsonNode body = json.readTree(exchange.getRequestBody());
            Object result = switch (path) {
                case "/cgi-bin/stable_token" -> Map.of("access_token", "fake", "expires_in", 7200);
                case "/wxa/sec/order/is_trade_managed" -> Map.of("errcode", 0, "is_trade_managed", managed);
                case "/wxa/sec/order/get_order" -> {
                    if (expired) {
                        expired = false;
                        yield Map.of("errcode", 42001);
                    }
                    yield Map.of("errcode", 0, "order", Map.of("transaction_id", transactionId,
                            "merchant_trade_no", "pay1", "openid", "payer1", "order_state", state,
                            "shipping", Map.of("logistics_type", 4, "finish_shipping", true)));
                }
                case "/cgi-bin/express/delivery/open_msg/get_delivery_list" -> Map.of("errcode", 0,
                        "delivery_list", List.of(Map.of("delivery_name", "顺丰速运", "delivery_id", "SF")));
                case "/wxa/sec/order/upload_shipping_info" -> {
                    uploads.add(body);
                    yield Map.of("errcode", uploadCode);
                }
                default -> Map.of("errcode", -1);
            };
            if (disconnect && path.endsWith("upload_shipping_info")) { exchange.close(); return; }
            byte[] bytes = json.writeValueAsBytes(result);
            exchange.sendResponseHeaders(200, bytes.length);
            try (var stream = exchange.getResponseBody()) { stream.write(bytes); }
        });
        server.start();
        mini = new WechatMiniAppProperties("wx-test", "test-secret",
                "http://127.0.0.1:" + server.getAddress().getPort(), Duration.ofSeconds(2), Duration.ofSeconds(2));
        client = new WechatMiniAppClient(mini, json, Clock.systemUTC());
        job = new TradeWechatShippingJob(queue, client, mini, pay("wx-test"));
    }

    private TradeWechatPayProperties pay(String appid) {
        return new TradeWechatPayProperties(true, "DIRECT", null, null, appid, null, null, null, null, null,
                null, null, null, null, null, null);
    }

    @AfterEach
    void stop() { server.stop(0); }

    private void prepare(String mode, String status, int attempts) {
        var task = new Task(UUID.randomUUID(), attempts, "wx1", "pay1", mode, "顺丰", "SF12345678", "1234",
                "飞行器*1", status);
        pending = task;

    }

    @Test
    void expressUsesWechatCodeMaskedContactAndOnlyTheVerifiedPayer() {
        prepare("EXPRESS", "SHIPPED", 1);
        expired = true;
        job.dispatch();
        assertThat(result).isEqualTo("UPLOADED");
        assertThat(retryAt).isNull();
        assertThat(calls.stream().filter(x -> x.endsWith("stable_token")).count()).isEqualTo(2);
        assertThat(uploads).hasSize(1);
        JsonNode body = uploads.getFirst();
        assertThat(body.at("/order_key/transaction_id").asText()).isEqualTo("wx1");
        assertThat(body.at("/order_key/order_number_type").asInt()).isEqualTo(2);
        assertThat(body.at("/payer/openid").asText()).isEqualTo("payer1");
        assertThat(body.path("logistics_type").asInt()).isEqualTo(1);
        assertThat(body.at("/shipping_list/0/express_company").asText()).isEqualTo("SF");
        assertThat(body.at("/shipping_list/0/contact/receiver_contact").asText()).isEqualTo("****1234");
        assertThat(body.at("/shipping_list/0/tracking_no").asText()).isEqualTo("SF12345678");
    }

    @Test
    void pickupOmitsLogisticsAndRetryChecksRemoteState() {
        prepare("PICKUP", "COMPLETED", 1);
        job.dispatch();
        state = 2;
        job.dispatch();
        assertThat(result).isEqualTo("ALREADY_UPLOADED");
        assertThat(retryAt).isNull();
        assertThat(uploads).hasSize(1);
        assertThat(uploads.getFirst().path("logistics_type").asInt()).isEqualTo(4);
        assertThat(uploads.getFirst().at("/shipping_list/0").size()).isOne();
        assertThat(uploads.getFirst().at("/shipping_list/0/item_desc").asText()).isEqualTo("飞行器*1");
    }

    @Test
    void disabledPlatformDoesNotConsumeTasks() {
        managed = false;
        job.dispatch();
        assertThat(claims).isZero();
        assertThat(uploads).isEmpty();
    }

    @Test
    void refundedAndMismatchedOrdersNeverUpload() {
        prepare("EXPRESS", "SHIPPED", 1);
        state = 5;
        job.dispatch();
        assertThat(result).isEqualTo("REFUNDED");
        assertThat(retryAt).isNull();
        state = 1;
        transactionId = "other";
        job.dispatch();
        assertThat(result).isEqualTo("ORDER_MISMATCH");
        assertThat(retryAt).isNull();
        assertThat(uploads).isEmpty();
    }

    @Test
    void rejectsInconsistentAppId() {
        assertThatThrownBy(() -> new TradeWechatShippingJob(queue, client, mini, pay("other")))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void failureRetriesWithLimit() {
        uploadCode = -1;
        prepare("PICKUP", "COMPLETED", 1);
        job.dispatch();
        assertThat(result).isEqualTo("WX_-1");
        assertThat(retryAt).isNotNull();
        prepare("PICKUP", "COMPLETED", 7);
        job.dispatch();
        assertThat(result).isEqualTo("WX_-1");
        assertThat(retryAt).isNull();
    }

    @Test
    void lostResponseIsRetriedWithoutClaimingSuccess() {
        prepare("PICKUP", "COMPLETED", 1);
        disconnect = true;
        job.dispatch();
        assertThat(result).isEqualTo("REQUEST_FAILED");
        assertThat(retryAt).isNotNull();
        assertThat(uploads).hasSize(1);
        disconnect = false;
        state = 2;
        job.dispatch();
        assertThat(result).isEqualTo("ALREADY_UPLOADED");
        assertThat(uploads).hasSize(1);
    }
}
