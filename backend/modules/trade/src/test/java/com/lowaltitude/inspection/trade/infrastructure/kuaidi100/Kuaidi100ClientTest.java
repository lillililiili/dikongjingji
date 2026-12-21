package com.lowaltitude.inspection.trade.infrastructure.kuaidi100;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import java.io.IOException;
import java.net.URLDecoder;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Flow;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Sync;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeLogisticsMapper.Task;
import org.junit.jupiter.api.Test;

class Kuaidi100ClientTest {
    private static final String BASE = "https://test.example.org";
    private Task task(String code, String phone) {
        return new Task(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), code, "TEST123456", phone, 1, Sync.PENDING);
    }

    @Test
    void sendsOnlyRequiredFieldsAndUsesIndependentSaltAndCallbackId() {
        for (String code : List.of("shunfeng", "zhongtong", "yuantong")) {
            var task = task(code, "0123");
            var client = new Kuaidi100Client("test-key", BASE + "/", request -> {
                assertThat(request.uri().toString()).isEqualTo("https://poll.kuaidi100.com/poll");
                assertThat(request.method()).isEqualTo("POST");
                assertThat(request.headers().firstValue("Content-Type")).get().asString()
                        .startsWith("application/x-www-form-urlencoded");
                String body = form(request);
                assertThat(body).startsWith("schema=json&param=");
                var param = new ObjectMapper().readTree(URLDecoder.decode(body.substring(body.indexOf("param=") + 6),
                        StandardCharsets.UTF_8));
                assertThat(param.size()).isEqualTo(4);
                assertThat(param.path("company").asText()).isEqualTo(code);
                assertThat(param.path("number").asText()).isEqualTo(task.trackingNo());
                var options = param.path("parameters");
                assertThat(options.path("callbackurl").asText()).isEqualTo(BASE + "/api/v1/trade/logistics/kuaidi100/" + task.subscriptionId());
                assertThat(options.path("salt").asText()).isEqualTo(task.salt().toString().replace("-", ""));
                assertThat(options.path("resultv2").asText()).isEqualTo("4");
                if ("yuantong".equals(code)) assertThat(options.has("phone")).isFalse();
                else assertThat(options.path("phone").asText()).isEqualTo("0123");
                assertThat(body).doesNotContain(task.orderId().toString());
                return "{\"result\":true,\"returnCode\":\"200\"}";
            });
            assertThat(client.subscribe(task)).isEqualTo(Sync.ACTIVE);
        }
    }

    @Test
    void invalidConfigAndMissingVerificationCannotTransmit() {
        var transport = mock(Kuaidi100Client.Transport.class);
        var sf = task("shunfeng", null);
        assertThat(new Kuaidi100Client("", BASE, transport).subscribe(sf)).isEqualTo(Sync.DISABLED);
        assertThat(new Kuaidi100Client("test", "http://test.invalid", transport).subscribe(sf)).isEqualTo(Sync.DISABLED);
        assertThat(new Kuaidi100Client("test", BASE, transport).subscribe(sf)).isEqualTo(Sync.INVALID);
        verifyNoInteractions(transport);
    }

    @Test
    void distinguishesDuplicateExhaustedInvalidAndRetryableResponses() {
        var task = task("yuantong", null);
        for (String code : List.of("501", "600", "601", "701", "700", "500")) {
            var client = new Kuaidi100Client("key", BASE, req -> "{\"returnCode\":\"" + code + "\"}");
            assertThat(client.subscribe(task)).isEqualTo(switch (code) {
                case "501" -> Sync.ACTIVE;
                case "600", "601" -> Sync.DISABLED;
                case "701" -> Sync.INVALID;
                case "700" -> Sync.UNSUPPORTED;
                default -> Sync.FAILED;
            });
        }
        assertThat(new Kuaidi100Client("key", BASE, req -> { throw new IOException(); })
                .subscribe(task)).isEqualTo(Sync.FAILED);
    }

    private static String form(HttpRequest request) {
        var subscriber = HttpResponse.BodySubscribers.ofString(StandardCharsets.UTF_8);
        request.bodyPublisher().orElseThrow().subscribe(new Flow.Subscriber<>() {
            public void onSubscribe(Flow.Subscription sub) { subscriber.onSubscribe(sub); }
            public void onNext(ByteBuffer data) { subscriber.onNext(List.of(data)); }
            public void onError(Throwable ex) { subscriber.onError(ex); }
            public void onComplete() { subscriber.onComplete(); }
        });
        return subscriber.getBody().toCompletableFuture().join();
    }
}
