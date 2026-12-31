package com.lowaltitude.inspection.bootstrap.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.identity.application.account.AccountException;
import com.lowaltitude.inspection.identity.application.account.AccountException.Error;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

class HttpWechatMiniAppPhoneResolverTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final Clock fixedClock = Clock.fixed(Instant.parse("2026-12-30T06:00:00Z"), ZoneOffset.UTC);
    private HttpServer server;

    @AfterEach
    void tearDown() {
        if (server != null) {
            server.stop(0);
        }
    }

    private String startServer(
            AtomicInteger tokenCalls,
            AtomicInteger phoneCalls,
            AtomicReference<String> lastTokenBody,
            AtomicReference<String> tokenResponse,
            AtomicReference<String> phoneResponse
    ) throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/cgi-bin/stable_token", exchange -> {
            tokenCalls.incrementAndGet();
            lastTokenBody.set(readBody(exchange));
            writeJson(exchange, 200, tokenResponse.get());
        });
        server.createContext("/wxa/business/getuserphonenumber", exchange -> {
            phoneCalls.incrementAndGet();
            writeJson(exchange, 200, phoneResponse.get());
        });
        server.start();
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @Test
    void cachesStableTokenAcrossCallsAndNormalizesPhone() throws IOException {
        AtomicInteger tokenCalls = new AtomicInteger();
        AtomicInteger phoneCalls = new AtomicInteger();
        AtomicReference<String> lastTokenBody = new AtomicReference<>();
        String baseUrl = startServer(
                tokenCalls,
                phoneCalls,
                lastTokenBody,
                new AtomicReference<>("{\"access_token\":\"tok-1\",\"expires_in\":7200}"),
                new AtomicReference<>("{\"errcode\":0,\"errmsg\":\"ok\",\"phone_info\":{\"phoneNumber\":\"+86 18158620439\",\"purePhoneNumber\":\"18158620439\",\"countryCode\":\"86\"}}")
        );

        HttpWechatMiniAppPhoneResolver resolver = new HttpWechatMiniAppPhoneResolver(
                new WechatMiniAppProperties("wx-test-id", "test-secret", baseUrl, Duration.ofSeconds(2), Duration.ofSeconds(2)),
                objectMapper,
                fixedClock
        );

        assertThat(resolver.resolvePhoneNumber("code-a")).isEqualTo("18158620439");
        assertThat(resolver.resolvePhoneNumber("code-b")).isEqualTo("18158620439");
        assertThat(tokenCalls.get()).isEqualTo(1);
        assertThat(phoneCalls.get()).isEqualTo(2);
        assertThat(lastTokenBody.get()).contains("\"force_refresh\":false");
    }

    @Test
    void retriesOnceWithForceRefreshWhenTokenExpired() throws IOException {
        AtomicInteger tokenCalls = new AtomicInteger();
        AtomicInteger phoneCalls = new AtomicInteger();
        AtomicReference<String> lastTokenBody = new AtomicReference<>();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/cgi-bin/stable_token", exchange -> {
            int n = tokenCalls.incrementAndGet();
            lastTokenBody.set(readBody(exchange));
            writeJson(exchange, 200, "{\"access_token\":\"tok-" + n + "\",\"expires_in\":7200}");
        });
        server.createContext("/wxa/business/getuserphonenumber", exchange -> {
            int n = phoneCalls.incrementAndGet();
            if (n == 1) {
                writeJson(exchange, 200, "{\"errcode\":40001,\"errmsg\":\"invalid credential\"}");
            } else {
                writeJson(exchange, 200, "{\"errcode\":0,\"errmsg\":\"ok\",\"phone_info\":{\"purePhoneNumber\":\"18158620439\",\"countryCode\":\"86\"}}");
            }
        });
        server.start();
        String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();

        HttpWechatMiniAppPhoneResolver resolver = new HttpWechatMiniAppPhoneResolver(
                new WechatMiniAppProperties("wx-test-id", "test-secret", baseUrl, Duration.ofSeconds(2), Duration.ofSeconds(2)),
                objectMapper,
                fixedClock
        );

        assertThat(resolver.resolvePhoneNumber("code-retry")).isEqualTo("18158620439");
        assertThat(tokenCalls.get()).isEqualTo(2);
        assertThat(phoneCalls.get()).isEqualTo(2);
        assertThat(lastTokenBody.get()).contains("\"force_refresh\":true");
    }

    @Test
    void mapsInvalidPhoneCodeAndNonMainlandPhoneToInvalid() throws IOException {
        AtomicInteger tokenCalls = new AtomicInteger();
        AtomicInteger phoneCalls = new AtomicInteger();
        AtomicReference<String> phoneResponse = new AtomicReference<>("{\"errcode\":40029,\"errmsg\":\"invalid code\"}");
        String baseUrl = startServer(
                tokenCalls,
                phoneCalls,
                new AtomicReference<>(),
                new AtomicReference<>("{\"access_token\":\"tok-1\",\"expires_in\":7200}"),
                phoneResponse
        );
        HttpWechatMiniAppPhoneResolver resolver = new HttpWechatMiniAppPhoneResolver(
                new WechatMiniAppProperties("wx-test-id", "test-secret", baseUrl, Duration.ofSeconds(2), Duration.ofSeconds(2)),
                objectMapper,
                fixedClock
        );

        assertThatThrownBy(() -> resolver.resolvePhoneNumber("bad-code"))
                .extracting(e -> ((AccountException) e).error())
                .isEqualTo(Error.WECHAT_PHONE_CODE_INVALID);

        phoneResponse.set("{\"errcode\":0,\"errmsg\":\"ok\",\"phone_info\":{\"purePhoneNumber\":\"91234567\",\"countryCode\":\"852\"}}");
        assertThatThrownBy(() -> resolver.resolvePhoneNumber("hk-code"))
                .extracting(e -> ((AccountException) e).error())
                .isEqualTo(Error.WECHAT_PHONE_CODE_INVALID);
    }

    @Test
    void rejectsWhenCredentialsAreMissing() {
        HttpWechatMiniAppPhoneResolver resolver = new HttpWechatMiniAppPhoneResolver(
                new WechatMiniAppProperties("", "", null, null, null),
                objectMapper,
                fixedClock
        );

        assertThatThrownBy(() -> resolver.resolvePhoneNumber("some-code"))
                .extracting(e -> ((AccountException) e).error())
                .isEqualTo(Error.WECHAT_AUTH_UNAVAILABLE);
    }

    private static String readBody(HttpExchange exchange) throws IOException {
        return new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    }

    private static void writeJson(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }
}
