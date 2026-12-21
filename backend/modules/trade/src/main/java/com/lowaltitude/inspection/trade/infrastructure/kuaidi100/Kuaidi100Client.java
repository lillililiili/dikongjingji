package com.lowaltitude.inspection.trade.infrastructure.kuaidi100;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.trade.application.TradeLogistics;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Sync;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeLogisticsMapper.Task;

/** 开放平台标准订阅（非云市场 AppCode）。回调验签只依赖单票盐，Key 只用于出站。 */
public final class Kuaidi100Client {
    private static final URI POLL = URI.create("https://poll.kuaidi100.com/poll");
    private static final ObjectMapper JSON = new ObjectMapper();
    private final String key;
    private final String callbackBase;
    private final Transport transport;

    @FunctionalInterface
    interface Transport {
        String post(HttpRequest request) throws IOException, InterruptedException;
    }

    public Kuaidi100Client(String key, String callbackBase) {
        this(key, callbackBase, newTransport());
    }

    Kuaidi100Client(String key, String callbackBase, Transport transport) {
        this.key = key.strip();
        this.callbackBase = callbackBase.strip().replaceFirst("/+$", "");
        this.transport = transport;
    }

    private static Transport newTransport() {
        HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
        return request -> {
            var response = client.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() != 200) throw new IOException("Subscription request failed");
            return response.body();
        };
    }

    public boolean configured() {
        if (key.isBlank() || callbackBase.isBlank()) return false;
        try {
            URI base = URI.create(callbackBase);
            return "https".equals(base.getScheme()) && base.getHost() != null && base.getUserInfo() == null
                    && base.getQuery() == null && base.getFragment() == null;
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    public Sync subscribe(Task task) {
        if (!configured()) return Sync.DISABLED;
        Map<String, String> options = new LinkedHashMap<>();
        options.put("callbackurl", callbackBase + "/api/v1/trade/logistics/kuaidi100/" + task.subscriptionId());
        options.put("salt", task.salt().toString().replace("-", ""));
        options.put("resultv2", "4");
        if (TradeLogistics.needsPhone(task.carrierCode())) {
            if (task.phoneSuffix() == null || !task.phoneSuffix().matches("[0-9]{4}")) return Sync.INVALID;
            options.put("phone", task.phoneSuffix());
        }
        try {
            String param = JSON.writeValueAsString(Map.of("company", task.carrierCode(), "number", task.trackingNo(),
                    "key", key, "parameters", options));
            String body = "schema=json&param=" + URLEncoder.encode(param, StandardCharsets.UTF_8);
            var request = HttpRequest.newBuilder(POLL).timeout(Duration.ofSeconds(6))
                    .header("Content-Type", "application/x-www-form-urlencoded;charset=UTF-8")
                    .POST(HttpRequest.BodyPublishers.ofString(body)).build();
            var reply = JSON.readTree(transport.post(request));
            return switch (reply.path("returnCode").asText()) {
                case "200" -> reply.path("result").asBoolean() ? Sync.ACTIVE : Sync.FAILED;
                case "501" -> Sync.ACTIVE; // 上一次超时后，服务商已在监控此单。
                case "700", "702" -> Sync.UNSUPPORTED;
                case "701" -> Sync.INVALID;
                case "600", "601", "502" -> Sync.DISABLED;
                default -> Sync.FAILED;
            };
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return Sync.FAILED;
        } catch (IOException | RuntimeException ex) {
            // 不记录请求、响应、解析异常原文，里面可能含账号或运单信息。
            return Sync.FAILED;
        }
    }
}
