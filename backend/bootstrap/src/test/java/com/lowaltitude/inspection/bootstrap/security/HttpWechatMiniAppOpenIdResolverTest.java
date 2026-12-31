package com.lowaltitude.inspection.bootstrap.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.trade.application.TradeException;
import com.lowaltitude.inspection.trade.application.TradeException.Error;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

class HttpWechatMiniAppOpenIdResolverTest {

    private HttpServer server;

    @AfterEach
    void tearDown() {
        if (server != null) {
            server.stop(0);
        }
    }

    private HttpWechatMiniAppOpenIdResolver resolver(int port, String appId, String secret) {
        return new HttpWechatMiniAppOpenIdResolver(
                new WechatMiniAppProperties(
                        appId, secret, "http://127.0.0.1:" + port, Duration.ofSeconds(2), Duration.ofSeconds(2)),
                new ObjectMapper());
    }

    private HttpServer start(int status, String responseBody, AtomicReference<String> capturedQuery) throws IOException {
        HttpServer httpServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        httpServer.createContext("/sns/jscode2session", exchange -> {
            capturedQuery.set(exchange.getRequestURI().getRawQuery());
            byte[] bytes = responseBody.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        httpServer.start();
        server = httpServer;
        return httpServer;
    }

    @Test
    void resolvesOpenIdFromJsCode2Session() throws Exception {
        AtomicReference<String> query = new AtomicReference<>();
        HttpServer httpServer = start(200, "{\"openid\":\"oUpF8uMuAJO_M2pxb1Q9zNjWeS6o\",\"session_key\":\"secret\"}", query);

        String openId = resolver(httpServer.getAddress().getPort(), "wx123456", "sec123").resolveOpenId("js-code-1");

        assertThat(openId).isEqualTo("oUpF8uMuAJO_M2pxb1Q9zNjWeS6o");
        assertThat(query.get())
                .contains("appid=wx123456")
                .contains("secret=sec123")
                .contains("js_code=js-code-1")
                .contains("grant_type=authorization_code");
    }

    @Test
    void rejectsBlankOrInvalidCodeAndUnavailableConfig() throws Exception {
        AtomicReference<String> query = new AtomicReference<>();
        HttpServer httpServer = start(200, "{\"errcode\":40029,\"errmsg\":\"invalid code\"}", query);
        int port = httpServer.getAddress().getPort();

        assertThatThrownBy(() -> resolver(port, "wx123", "sec123").resolveOpenId(" "))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> resolver(port, "wx123", "sec123").resolveOpenId("bad-code"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> resolver(port, "", "").resolveOpenId("code"))
                .isInstanceOf(TradeException.class)
                .extracting(e -> ((TradeException) e).error()).isEqualTo(Error.CHANNEL_UNAVAILABLE);
    }

    @Test
    void mapsWechatServerErrorsToChannelUnavailable() throws Exception {
        AtomicReference<String> query = new AtomicReference<>();
        HttpServer httpServer = start(200, "{\"errcode\":-1,\"errmsg\":\"system busy\"}", query);

        assertThatThrownBy(() -> resolver(httpServer.getAddress().getPort(), "wx123", "sec123").resolveOpenId("code"))
                .isInstanceOf(TradeException.class)
                .extracting(e -> ((TradeException) e).error()).isEqualTo(Error.CHANNEL_UNAVAILABLE);
    }
}
