package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.content.application.NewsIntelligence;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.util.concurrent.atomic.AtomicInteger;

/** 仅模拟千问响应。图片读取、请求组装、回执判定仍由生产适配器执行。 */
public final class LoopbackImageReview implements AutoCloseable {
    public enum Scenario { PASS, REJECT, MISSING_USAGE, MISSING_FILE }

    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpServer server;
    private final AtomicInteger requests = new AtomicInteger();
    private volatile JsonNode sent;

    public LoopbackImageReview(Scenario scenario) throws IOException {
        String verdict = """
                {"category":"TECHNOLOGY","image":"%s","relevant":true,"supported":true,"accurate":true,
                 "expression":true,"nonNews":true,"nonPromotional":true,"safe":true,"noInjection":true,"credits":true}
                """.formatted(scenario == Scenario.REJECT ? "BLOCK" : "SAFE");
        var reply = mapper.createObjectNode().put("request_id", "offline-review-1");
        var usage = reply.putObject("usage").put("input_tokens", 240).put("output_tokens", 80);
        if (scenario != Scenario.MISSING_USAGE) usage.put("image_tokens", 64).put("image_count", 1);
        reply.putObject("output").putArray("choices").addObject().put("finish_reason", "stop")
                .putObject("message").put("role", "assistant").putArray("content").addObject().put("text", verdict);
        byte[] response = mapper.writeValueAsBytes(reply);
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            try (exchange) {
                requests.incrementAndGet();
                sent = mapper.readTree(exchange.getRequestBody());
                exchange.sendResponseHeaders(200, response.length);
                exchange.getResponseBody().write(response);
            }
        });
        server.start();
    }

    public NewsIntelligence client(OpsMediaService media) {
        // 检索、编稿和终审均锁定同一回环端点，出现额外请求就会计入次数。
        var endpoint = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/review");
        var dash = new DashScopeNewsClient(endpoint, "offline-key", mapper, DashScopeNewsClient.REQUEST_TIMEOUT);
        var reviewer = new QwenNewsReview(endpoint, "offline-key", mapper,
                url -> NewsIntelligenceConfiguration.readImage(media, url));
        return new AliyunNewsIntelligence(dash, reviewer);
    }

    public int requests() { return requests.get(); }
    public JsonNode sent() { return sent; }
    @Override public void close() { server.stop(0); }
}
