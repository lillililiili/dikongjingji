package com.lowaltitude.inspection.notification.infrastructure.push;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.lowaltitude.inspection.notification.application.PushGateway;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 个推 RestAPI V2（UniPush 2.0 的底层就是个推，App 上报的 pushClientId 就是个推的 cid）。
 * 只用 JDK 自带的 HttpClient 和模块里已有的 Jackson，不加 SDK。
 *
 * <ul>
 *   <li>鉴权 {@code POST /auth}：sign = SHA256(appkey + timestamp + mastersecret)，token 按返回的 expire_time 缓存，
 *       提前 5 分钟换新；多线程同时发现过期只换一次；个推答 token 失效时换一次、重试一次。</li>
 *   <li>单推 {@code POST /push/single/cid}：标题、正文和透传 payload（见 {@link #payload}），离线保留 2 小时；
 *       iOS 走 APNs（push_channel.ios），Android 走厂商通道（push_channel.android.ups）。</li>
 *   <li>应答 code 不是 0 就抛 {@link IllegalStateException}，由 PushDispatcher 记失败。
 *       日志和异常里不出现 appkey、mastersecret、token，cid 只打最后 4 位。</li>
 * </ul>
 */
public final class GetuiPushGateway implements PushGateway {

    private static final Logger log = LoggerFactory.getLogger(GetuiPushGateway.class);

    static final Duration TIMEOUT = Duration.ofSeconds(5);
    static final Duration TOKEN_RENEWAL_MARGIN = Duration.ofMinutes(5);
    /** settings.ttl 的单位是毫秒。 */
    static final long OFFLINE_TTL_MILLIS = Duration.ofHours(2).toMillis();
    /** 个推“token 不合法 / 已过期”的业务码。 */
    static final int CODE_TOKEN_INVALID = 10001;

    private final Settings settings;
    private final HttpClient client;
    private final ObjectMapper json;
    private final Clock clock;
    private final Object tokenLock = new Object();
    private volatile Token token;

    /** 个推应用的凭据。{@link #require} 在装配时检查，三项都不能空。 */
    public record Settings(String appId, String appKey, String masterSecret, String endpoint) {

        public static Settings require(String appId, String appKey, String masterSecret, String endpoint) {
            return new Settings(
                    required(appId, "notification.push.getui.app-id"),
                    required(appKey, "notification.push.getui.app-key"),
                    required(masterSecret, "notification.push.getui.master-secret"),
                    required(endpoint, "notification.push.getui.endpoint"));
        }

        private static String required(String value, String property) {
            if (value == null || value.isBlank()) {
                // 只报配置名，不报别的：这几项都是密钥。
                throw new IllegalStateException(property + " must be configured when notification.push.provider=getui");
            }
            return value.trim();
        }
    }

    public GetuiPushGateway(Settings settings, Clock clock) {
        this(settings, HttpClient.newBuilder()
                .connectTimeout(TIMEOUT)
                .followRedirects(HttpClient.Redirect.NEVER)
                .version(HttpClient.Version.HTTP_1_1)
                .build(), new ObjectMapper(), clock);
    }

    GetuiPushGateway(Settings settings, HttpClient client, ObjectMapper json, Clock clock) {
        this.settings = settings;
        this.client = client;
        this.json = json;
        this.clock = clock;
    }

    @Override
    public void send(PushMessage message) {
        String body = pushBody(message);
        Token current = currentToken();
        Reply reply = post("/push/single/cid", current.value(), body);
        if (reply.tokenInvalid()) {
            // token 被个推判为失效（过期、被别处刷新掉）：换一个，只重试这一次。
            Token renewed = renewToken(current);
            reply = post("/push/single/cid", renewed.value(), body);
        }
        if (reply.code() != 0) {
            log.warn("getui push to {} device …{} failed: http {} code {} {}", message.platform(),
                    tail(message.clientId()), reply.status(), reply.code(), reply.msg());
            throw new IllegalStateException("getui push failed: code " + reply.code() + " for device …"
                    + tail(message.clientId()));
        }
    }

    /**
     * 透传给 App 的 JSON：{@code {"targetType":"TRADE_ORDER","targetId":"<uuid>","targetSubId":null,"messageId":"<uuid>","category":"TRADE_LOGISTICS"}}。
     * App 点开通知时自己解析并跳到对应页面；和站内信一样只放稳定 ID，不放敏感内容。
     */
    String payload(PushMessage message) {
        ObjectNode node = json.createObjectNode();
        node.put("targetType", message.targetType().name());
        node.put("targetId", message.targetId() == null ? null : message.targetId().toString());
        node.put("targetSubId", message.targetSubId() == null ? null : message.targetSubId().toString());
        node.put("messageId", message.messageId() == null ? null : message.messageId().toString());
        node.put("category", message.category().name());
        return write(node);
    }

    String pushBody(PushMessage message) {
        String payload = payload(message);
        ObjectNode root = json.createObjectNode();
        // 个推单推允许 10–32 位；去掉分隔符保留完整 UUID，鉴权重试复用这份请求体。
        root.put("request_id", UUID.randomUUID().toString().replace("-", ""));
        root.putObject("settings").put("ttl", OFFLINE_TTL_MILLIS);
        root.putObject("audience").putArray("cid").add(message.clientId());

        ObjectNode notification = root.putObject("push_message").putObject("notification");
        notification.put("title", message.title());
        notification.put("body", message.body());
        notification.put("click_type", "payload");
        notification.put("payload", payload);

        ObjectNode channel = root.putObject("push_channel");
        ObjectNode ios = channel.putObject("ios");
        ios.put("type", "notify");
        ios.put("payload", payload);
        ObjectNode aps = ios.putObject("aps");
        ObjectNode alert = aps.putObject("alert");
        alert.put("title", message.title());
        alert.put("body", message.body());
        aps.put("content-available", 0);
        ObjectNode ups = channel.putObject("android").putObject("ups").putObject("notification");
        ups.put("title", message.title());
        ups.put("body", message.body());
        ups.put("click_type", "payload");
        ups.put("payload", payload);
        return write(root);
    }

    // ---- token ----

    private Token currentToken() {
        Token cached = token;
        if (cached != null && cached.usableAt(clock.instant())) {
            return cached;
        }
        return renewToken(cached);
    }

    /** 换 token。几个线程同时进来时只有第一个真的去换，后面的直接用它换来的。 */
    private Token renewToken(Token stale) {
        synchronized (tokenLock) {
            Token cached = token;
            if (cached != null && cached != stale && cached.usableAt(clock.instant())) {
                return cached;
            }
            Token fresh = authenticate();
            token = fresh;
            return fresh;
        }
    }

    private Token authenticate() {
        String timestamp = Long.toString(clock.millis());
        ObjectNode body = json.createObjectNode();
        body.put("sign", sign(settings.appKey(), timestamp, settings.masterSecret()));
        body.put("timestamp", timestamp);
        body.put("appkey", settings.appKey());
        Reply reply = post("/auth", null, write(body));
        JsonNode data = reply.data();
        String value = data == null ? null : data.path("token").asText(null);
        if (reply.code() != 0 || value == null || value.isBlank()) {
            log.warn("getui auth failed: http {} code {} {}", reply.status(), reply.code(), reply.msg());
            throw new IllegalStateException("getui auth failed: code " + reply.code());
        }
        Instant expiresAt = Instant.ofEpochMilli(data.path("expire_time").asLong(0));
        return new Token(value, expiresAt);
    }

    /** sign = SHA256(appkey + timestamp + mastersecret)，小写十六进制。 */
    static String sign(String appKey, String timestamp, String masterSecret) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest((appKey + timestamp + masterSecret).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is not available", exception);
        }
    }

    private record Token(String value, Instant expiresAt) {
        boolean usableAt(Instant now) {
            return now.plus(TOKEN_RENEWAL_MARGIN).isBefore(expiresAt);
        }
    }

    // ---- transport ----

    private Reply post(String path, String tokenHeader, String body) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(settings.endpoint() + "/" + settings.appId() + path))
                .timeout(TIMEOUT)
                .header("Content-Type", "application/json;charset=utf-8")
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));
        if (tokenHeader != null) {
            request.header("token", tokenHeader);
        }
        HttpResponse<String> response;
        try {
            response = client.send(request.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (IOException exception) {
            throw new IllegalStateException("getui " + path + " request failed: " + exception.getClass().getSimpleName());
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("getui " + path + " request interrupted");
        }
        return Reply.parse(json, response.statusCode(), response.body());
    }

    private record Reply(int status, int code, String msg, JsonNode data) {

        static Reply parse(ObjectMapper json, int status, String body) {
            try {
                JsonNode node = body == null || body.isBlank() ? null : json.readTree(body);
                if (node == null || !node.isObject()) {
                    return new Reply(status, -1, "no json reply", null);
                }
                return new Reply(status, node.path("code").asInt(-1), node.path("msg").asText(""), node.get("data"));
            } catch (JsonProcessingException exception) {
                return new Reply(status, -1, "unreadable reply", null);
            }
        }

        boolean tokenInvalid() {
            return status == 401 || code == CODE_TOKEN_INVALID;
        }
    }

    private String write(JsonNode node) {
        try {
            return json.writeValueAsString(node);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("getui request could not be serialised", exception);
        }
    }

    private static String tail(String clientId) {
        return clientId == null || clientId.length() <= 4 ? "****" : clientId.substring(clientId.length() - 4);
    }
}
