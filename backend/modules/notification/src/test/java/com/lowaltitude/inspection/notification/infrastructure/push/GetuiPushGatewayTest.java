package com.lowaltitude.inspection.notification.infrastructure.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.notification.application.NotificationCategory;
import com.lowaltitude.inspection.notification.application.NotificationTargetType;
import com.lowaltitude.inspection.notification.application.PushGateway.PushMessage;
import com.lowaltitude.inspection.notification.application.PushGateway.PushPlatform;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** 个推 RestAPI V2 适配器：对着本机回环上用 JDK HttpServer 起的假个推验签名、token 缓存、请求体和失败处理。 */
class GetuiPushGatewayTest {

    private static final String APP_ID = "app-1";
    private static final String APP_KEY = "key-1";
    private static final String MASTER_SECRET = "secret-1";
    private static final Instant NOW = Instant.parse("2026-11-30T02:00:00Z");
    private static final UUID TARGET = UUID.fromString("60000000-0000-4000-8000-000000000001");

    private final ObjectMapper json = new ObjectMapper();
    private final List<JsonNode> authRequests = new CopyOnWriteArrayList<>();
    private final List<JsonNode> pushRequests = new CopyOnWriteArrayList<>();
    private final List<String> pushTokens = new CopyOnWriteArrayList<>();
    private final AtomicInteger tokenSerial = new AtomicInteger();
    private final MutableClock clock = new MutableClock(NOW);

    private HttpServer server;
    /** 下一次 auth 给的 token 过期时间（毫秒）；默认 24 小时后。 */
    private volatile long authExpireTime;
    /** 每次推送应答的脚本：按顺序取，用完了就一直答成功。 */
    private final List<Answer> pushAnswers = new ArrayList<>();
    private volatile CountDownLatch authGate;

    private record Answer(int status, String body) {
    }

    @BeforeEach
    void start() throws Exception {
        authExpireTime = NOW.plus(Duration.ofHours(24)).toEpochMilli();
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.setExecutor(Executors.newCachedThreadPool());
        server.createContext("/v2/" + APP_ID + "/auth", exchange -> {
            CountDownLatch gate = authGate;
            if (gate != null) {
                try {
                    gate.await(5, TimeUnit.SECONDS);
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                }
            }
            authRequests.add(read(exchange));
            String token = "tok-" + tokenSerial.incrementAndGet();
            reply(exchange, 200, "{\"code\":0,\"msg\":\"success\",\"data\":{\"expire_time\":\"" + authExpireTime
                    + "\",\"token\":\"" + token + "\"}}");
        });
        server.createContext("/v2/" + APP_ID + "/push/single/cid", exchange -> {
            pushRequests.add(read(exchange));
            pushTokens.add(exchange.getRequestHeaders().getFirst("token"));
            Answer answer;
            synchronized (pushAnswers) {
                answer = pushAnswers.isEmpty() ? new Answer(200,
                        "{\"code\":0,\"msg\":\"success\",\"data\":{\"$taskid\":{\"cid-android-1234\":\"successed_online\"}}}")
                        : pushAnswers.remove(0);
            }
            reply(exchange, answer.status(), answer.body());
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void signsTheAuthRequestWithSha256OfAppKeyTimestampAndMasterSecret() {
        gateway().send(message(PushPlatform.ANDROID, "cid-android-1234"));

        assertThat(authRequests).hasSize(1);
        JsonNode auth = authRequests.get(0);
        assertThat(auth.path("appkey").asText()).isEqualTo(APP_KEY);
        assertThat(auth.path("timestamp").asText()).isEqualTo(Long.toString(NOW.toEpochMilli()));
        // 固定输入的确定值：printf 'key-11796004000000secret-1' | shasum -a 256
        assertThat(NOW.toEpochMilli()).isEqualTo(1796004000000L);
        assertThat(GetuiPushGateway.sign("key-1", "1796004000000", "secret-1"))
                .isEqualTo("bb2a7df5b75b3390a41c936f7a26d0dcd323ecf4562e1035c45a778a7cc0b89b");
        assertThat(auth.path("sign").asText())
                .isEqualTo("bb2a7df5b75b3390a41c936f7a26d0dcd323ecf4562e1035c45a778a7cc0b89b");
        assertThat(pushTokens).containsExactly("tok-1");
    }

    @Test
    void buildsTheSinglePushBodyWithCidTitleBodyAndPassThroughPayload() throws Exception {
        gateway().send(message(PushPlatform.IOS, "cid-ios-5678"));

        assertThat(pushRequests).hasSize(1);
        JsonNode push = pushRequests.get(0);
        assertThat(push.path("request_id").asText()).matches("[0-9a-f]{32}");
        assertThat(push.path("settings").path("ttl").asLong()).isEqualTo(Duration.ofHours(2).toMillis());
        assertThat(push.path("audience").path("cid")).hasSize(1);
        assertThat(push.path("audience").path("cid").get(0).asText()).isEqualTo("cid-ios-5678");

        JsonNode notification = push.path("push_message").path("notification");
        assertThat(notification.path("title").asText()).isEqualTo("订单已发货");
        assertThat(notification.path("body").asText()).isEqualTo("您的商品订单已发出");
        assertThat(notification.path("click_type").asText()).isEqualTo("payload");
        JsonNode payload = json.readTree(notification.path("payload").asText());
        assertThat(payload.path("targetType").asText()).isEqualTo("TRADE_ORDER");
        assertThat(payload.path("targetId").asText()).isEqualTo(TARGET.toString());
        assertThat(payload.path("category").asText()).isEqualTo("TRADE_LOGISTICS");
        assertThat(payload.fieldNames()).toIterable().containsExactlyInAnyOrder("targetType", "targetId", "targetSubId", "messageId", "category");

        JsonNode ios = push.path("push_channel").path("ios");
        assertThat(ios.path("type").asText()).isEqualTo("notify");
        assertThat(ios.path("aps").path("alert").path("title").asText()).isEqualTo("订单已发货");
        assertThat(ios.path("aps").path("alert").path("body").asText()).isEqualTo("您的商品订单已发出");
        assertThat(json.readTree(ios.path("payload").asText())).isEqualTo(payload);
        JsonNode ups = push.path("push_channel").path("android").path("ups").path("notification");
        assertThat(ups.path("title").asText()).isEqualTo("订单已发货");
        assertThat(ups.path("click_type").asText()).isEqualTo("payload");
        assertThat(json.readTree(ups.path("payload").asText())).isEqualTo(payload);
        // 请求里没有密钥。
        assertThat(push.toString()).doesNotContain(MASTER_SECRET).doesNotContain(APP_KEY);
    }

    @Test
    void reusesTheTokenUntilFiveMinutesBeforeItExpiresThenRenewsOnce() {
        authExpireTime = NOW.plus(Duration.ofHours(1)).toEpochMilli();
        GetuiPushGateway gateway = gateway();

        gateway.send(message(PushPlatform.ANDROID, "cid-android-1234"));
        clock.advance(Duration.ofMinutes(54));
        gateway.send(message(PushPlatform.ANDROID, "cid-android-1234"));
        assertThat(authRequests).hasSize(1);
        assertThat(pushTokens).containsExactly("tok-1", "tok-1");

        // 还剩 5 分钟就算过期：换新。
        clock.advance(Duration.ofMinutes(1).plusSeconds(1));
        authExpireTime = clock.instant().plus(Duration.ofHours(1)).toEpochMilli();
        gateway.send(message(PushPlatform.ANDROID, "cid-android-1234"));
        assertThat(authRequests).hasSize(2);
        assertThat(pushTokens).containsExactly("tok-1", "tok-1", "tok-2");
    }

    @Test
    void concurrentSendersShareOneAuthentication() throws Exception {
        GetuiPushGateway gateway = gateway();
        authGate = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(6);
        try {
            List<Future<?>> futures = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                futures.add(pool.submit(() -> gateway.send(message(PushPlatform.ANDROID, "cid-android-1234"))));
            }
            Thread.sleep(200);
            authGate.countDown();
            for (Future<?> future : futures) {
                future.get(10, TimeUnit.SECONDS);
            }
        } finally {
            pool.shutdownNow();
        }
        assertThat(authRequests).hasSize(1);
        assertThat(pushTokens).hasSize(6).containsOnly("tok-1");
        assertThat(pushRequests).extracting(body -> body.path("request_id").asText())
                .hasSize(6).doesNotHaveDuplicates();
    }

    @Test
    void renewsTheTokenAndRetriesOnceWhenGetuiSaysTheTokenIsInvalid() {
        GetuiPushGateway gateway = gateway();
        gateway.send(message(PushPlatform.ANDROID, "cid-android-1234"));
        pushAnswers.add(new Answer(401, "{\"code\":10001,\"msg\":\"token不合法\"}"));

        gateway.send(message(PushPlatform.ANDROID, "cid-android-1234"));

        assertThat(authRequests).hasSize(2);
        assertThat(pushTokens).containsExactly("tok-1", "tok-1", "tok-2");
        assertThat(pushRequests).hasSize(3);
        assertThat(pushRequests.get(1).path("request_id")).isNotEqualTo(pushRequests.get(0).path("request_id"));
        assertThat(pushRequests.get(2)).isEqualTo(pushRequests.get(1));
    }

    @Test
    void aSecondTokenFailureIsNotRetriedAgain() {
        GetuiPushGateway gateway = gateway();
        pushAnswers.add(new Answer(200, "{\"code\":10001,\"msg\":\"token不合法\"}"));
        pushAnswers.add(new Answer(401, "{\"code\":10001,\"msg\":\"token不合法\"}"));

        assertThatThrownBy(() -> gateway.send(message(PushPlatform.ANDROID, "cid-android-1234")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("10001")
                .hasMessageNotContaining("tok-")
                .hasMessageNotContaining(MASTER_SECRET)
                .hasMessageNotContaining("cid-android-1234");
        assertThat(authRequests).hasSize(2);
        assertThat(pushRequests).hasSize(2);
    }

    @Test
    void aNonZeroCodeFailsTheSendWithoutLeakingSecretsOrTheWholeCid() {
        pushAnswers.add(new Answer(200, "{\"code\":20001,\"msg\":\"target user is invalid\"}"));

        assertThatThrownBy(() -> gateway().send(message(PushPlatform.ANDROID, "cid-android-1234")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("20001")
                .hasMessageContaining("…1234")
                .hasMessageNotContaining("cid-android-1234")
                .hasMessageNotContaining("tok-")
                .hasMessageNotContaining(APP_KEY)
                .hasMessageNotContaining(MASTER_SECRET);
        assertThat(pushRequests).hasSize(1);
    }

    @Test
    void anUnreadableReplyAlsoFails() {
        pushAnswers.add(new Answer(502, "<html>bad gateway</html>"));

        assertThatThrownBy(() -> gateway().send(message(PushPlatform.ANDROID, "cid-android-1234")))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void anAuthFailureFailsTheSend() {
        server.removeContext("/v2/" + APP_ID + "/auth");
        server.createContext("/v2/" + APP_ID + "/auth", exchange ->
                reply(exchange, 200, "{\"code\":20001,\"msg\":\"sign is invalid\"}"));

        assertThatThrownBy(() -> gateway().send(message(PushPlatform.ANDROID, "cid-android-1234")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("auth")
                .hasMessageNotContaining(MASTER_SECRET);
        assertThat(pushRequests).isEmpty();
    }

    @Test
    void settingsRequireEveryCredentialAndOnlyNameTheMissingProperty() {
        assertThatThrownBy(() -> GetuiPushGateway.Settings.require("", APP_KEY, MASTER_SECRET, endpoint()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("notification.push.getui.app-id")
                .hasMessageNotContaining(APP_KEY)
                .hasMessageNotContaining(MASTER_SECRET);
        assertThatThrownBy(() -> GetuiPushGateway.Settings.require(APP_ID, null, MASTER_SECRET, endpoint()))
                .hasMessageContaining("notification.push.getui.app-key");
        assertThatThrownBy(() -> GetuiPushGateway.Settings.require(APP_ID, APP_KEY, "   ", endpoint()))
                .hasMessageContaining("notification.push.getui.master-secret")
                .hasMessageNotContaining(APP_ID);
        assertThat(GetuiPushGateway.Settings.require(" " + APP_ID + " ", APP_KEY, MASTER_SECRET, endpoint()).appId())
                .isEqualTo(APP_ID);
    }

    // ---- helpers ----

    private GetuiPushGateway gateway() {
        return new GetuiPushGateway(GetuiPushGateway.Settings.require(APP_ID, APP_KEY, MASTER_SECRET, endpoint()),
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build(), json, clock);
    }

    private String endpoint() {
        return "http://" + server.getAddress().getHostString() + ":" + server.getAddress().getPort() + "/v2";
    }

    private static PushMessage message(PushPlatform platform, String cid) {
        return new PushMessage(UUID.randomUUID(), UUID.randomUUID(), platform, cid, NotificationCategory.TRADE_LOGISTICS,
                "订单已发货", "您的商品订单已发出", NotificationTargetType.TRADE_ORDER, TARGET);
    }

    private JsonNode read(HttpExchange exchange) throws IOException {
        return json.readTree(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
    }

    private static void reply(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }

    /** 可以往前拨的时钟。 */
    private static final class MutableClock extends Clock {
        private volatile Instant now;

        MutableClock(Instant now) {
            this.now = now;
        }

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
