package com.lowaltitude.inspection.live.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.FakeTencentCloudServer;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.TencentCloudApiClient;
import com.lowaltitude.inspection.bootstrap.infrastructure.tencent.TencentCloudSigner;
import com.lowaltitude.inspection.live.application.LiveException.Error;
import com.lowaltitude.inspection.live.application.LiveStreamProvider.StreamEvent;
import com.lowaltitude.inspection.live.application.LiveStreamProvider.StreamEventType;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.mock.env.MockEnvironment;

/** 腾讯云直播适配器：推流 / 播放鉴权地址、事件回调验签与映射、DropLiveStream 的 TC3 签名、配置缺项不启动。 */
class TencentLiveStreamProviderTest {

    /** 回调里的 t 是 1764500000，现在比它早一点。 */
    private static final Instant NOW = Instant.ofEpochSecond(1764499000L);
    private static final TencentCloudSigner.Credentials CREDENTIALS =
            new TencentCloudSigner.Credentials("AKIDtest000000000001", "test-secret-key");
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);

    private static TencentLiveStreamProperties properties(String playKey) {
        return new TencentLiveStreamProperties("AKIDtest000000000001", "test-secret-key", "push.example.com",
                "play.example.com", "live", "testkey", playKey, "cbkey", Duration.ofHours(24));
    }

    private TencentLiveStreamProvider provider(String playKey) {
        return TencentLiveStreamProvider.create(properties(playKey), objectMapper, clock);
    }

    @Test
    void thePushUrlCarriesTheTencentAuthenticationForAFixedKeyStreamAndExpiry() {
        // txTime = 0x5F7A0D00（1601834240 的大写十六进制），txSecret = MD5("testkey" + "room-abc" + "5F7A0D00")。
        assertThat(TencentLiveStreamProvider.pushUrl("push.example.com", "live", "room-abc", "testkey", 1601834240L))
                .isEqualTo("rtmp://push.example.com/live/room-abc"
                        + "?txSecret=1eea1f53ba9415bb42958546e935fd49&txTime=5F7A0D00");
        assertThat(TencentLiveStreamProvider.playUrl("play.example.com", "live", "room-abc", "", 1601834240L))
                .isEqualTo("https://play.example.com/live/room-abc.m3u8");
        assertThat(TencentLiveStreamProvider.playUrl("play.example.com", "live", "room-abc", "testkey", 1601834240L))
                .isEqualTo("https://play.example.com/live/room-abc.m3u8"
                        + "?txSecret=1eea1f53ba9415bb42958546e935fd49&txTime=5F7A0D00");
    }

    @Test
    void aNewStreamIsNamedAfterTheRoomAndExpiresAfterTheConfiguredTtl() {
        UUID roomId = UUID.fromString("f4a1b2c3-0000-4000-8000-000000000009");
        LiveStreamProvider.StreamCredentials stream = provider("playkey").createStream(roomId);

        assertThat(stream.streamId()).isEqualTo("room-f4a1b2c3-" + NOW.getEpochSecond());
        String txTime = Long.toHexString(NOW.plus(Duration.ofHours(24)).getEpochSecond()).toUpperCase();
        assertThat(stream.pushUrl()).isEqualTo("rtmp://push.example.com/live/" + stream.streamId() + "?txSecret="
                + TencentCloudSigner.md5Hex("testkey" + stream.streamId() + txTime) + "&txTime=" + txTime);
        assertThat(stream.playUrl()).isEqualTo("https://play.example.com/live/" + stream.streamId() + ".m3u8?txSecret="
                + TencentCloudSigner.md5Hex("playkey" + stream.streamId() + txTime) + "&txTime=" + txTime);
        assertThat(provider("").createStream(roomId).playUrl()).doesNotContain("txSecret");
    }

    @Test
    void aSignedCallbackIsMappedAndABadExpiredOrForeignOneIsRejected() {
        TencentLiveStreamProvider provider = provider("");
        // sign = MD5("cbkey" + "1764500000")
        String started = "{\"t\":1764500000,\"sign\":\"c91f4fc2639e0e6839dca4878ec5a714\",\"event_type\":1,"
                + "\"stream_id\":\"room-f4a1b2c3-1\",\"event_time\":1764498990,\"sequence\":\"6217405337271543537\"}";
        StreamEvent event = provider.verifyCallback(Map.of(), started);
        assertThat(event.streamId()).isEqualTo("room-f4a1b2c3-1");
        assertThat(event.type()).isEqualTo(StreamEventType.STARTED);
        assertThat(event.occurredAt()).isEqualTo(Instant.ofEpochSecond(1764498990L));
        assertThat(event.legacyEventId()).isEqualTo("6217405337271543537");
        assertThat(event.eventId()).hasSizeLessThanOrEqualTo(80);
        assertThat(provider.verifyCallback(Map.of(), started)).isEqualTo(event);

        String stopped = started.replace("\"event_type\":1", "\"event_type\":0");
        var interrupted = provider.verifyCallback(Map.of(), stopped);
        assertThat(interrupted.type()).isEqualTo(StreamEventType.INTERRUPTED);
        assertThat(interrupted.legacyEventId()).isEqualTo(event.legacyEventId());
        assertThat(interrupted.eventId()).isNotEqualTo(event.eventId());
        assertThat(provider.verifyCallback(Map.of(), stopped)).isEqualTo(interrupted);
        assertThat(provider.verifyCallback(Map.of(), started.replace("room-f4a1b2c3-1", "another-stream")).eventId())
                .isNotEqualTo(event.eventId());
        assertThat(provider.verifyCallback(Map.of(), started.replace("6217405337271543537", "next")).eventId())
                .isNotEqualTo(event.eventId());
        String noSequence = stopped.replace(",\"sequence\":\"6217405337271543537\"", "");
        var fallback = provider.verifyCallback(Map.of(), noSequence);
        assertThat(fallback.legacyEventId()).isEqualTo("room-f4a1b2c3-1|1764498990|0");
        assertThat(fallback.eventId()).isNotEqualTo(interrupted.eventId());
        assertThat(provider.verifyCallback(Map.of(), noSequence)).isEqualTo(fallback);

        assertRejected(provider, started.replace("c91f4fc2", "00000000"));
        assertRejected(provider, started.replace("\"t\":1764500000", "\"t\":1764500001"));
        assertRejected(provider, started.replace("\"event_type\":1", "\"event_type\":100"));
        assertRejected(provider, started.replace(",\"stream_id\":\"room-f4a1b2c3-1\"", ""));
        assertRejected(provider, "not json");
        assertRejected(provider, "");
        TencentLiveStreamProvider later = TencentLiveStreamProvider.create(properties(""), objectMapper,
                Clock.fixed(Instant.ofEpochSecond(1764500001L), ZoneOffset.UTC));
        assertRejected(later, started);
        TencentLiveStreamProvider otherKey = TencentLiveStreamProvider.create(new TencentLiveStreamProperties(
                "AKIDtest000000000001", "test-secret-key", "push.example.com", "play.example.com", "live", "testkey",
                "", "another", null), objectMapper, clock);
        assertRejected(otherKey, started);
    }

    @Test
    void dropLiveStreamIsSignedWithTc3AndAFailureIsOnlyLogged() throws Exception {
        try (FakeTencentCloudServer server = new FakeTencentCloudServer(CREDENTIALS)) {
            TencentCloudApiClient api = new TencentCloudApiClient(new TencentCloudApiClient.Service(server.endpoint(),
                    TencentLiveStreamProvider.API_SERVICE, TencentLiveStreamProvider.API_VERSION, null), CREDENTIALS,
                    objectMapper, Clock.systemUTC());
            TencentLiveStreamProvider provider = new TencentLiveStreamProvider(properties(""), api, objectMapper,
                    clock);

            provider.stopStream("room-f4a1b2c3-1");
            FakeTencentCloudServer.Received drop = server.requests().get(0);
            assertThat(drop.signatureValid()).isTrue();
            Matcher authorization = FakeTencentCloudServer.AUTHORIZATION.matcher(drop.headers().get("authorization"));
            assertThat(authorization.matches()).isTrue();
            assertThat(authorization.group(1)).isEqualTo("AKIDtest000000000001");
            assertThat(authorization.group(3)).isEqualTo("live");
            assertThat(drop.headers().get("authorization")).contains("TC3-HMAC-SHA256", "Credential=",
                    "SignedHeaders=", "Signature=").doesNotContain("test-secret-key");
            assertThat(drop.headers()).containsEntry("x-tc-action", "DropLiveStream")
                    .containsEntry("x-tc-version", "2018-08-01").doesNotContainKey("x-tc-region");
            JsonNode body = objectMapper.readTree(drop.body());
            assertThat(body.path("StreamName").asText()).isEqualTo("room-f4a1b2c3-1");
            assertThat(body.path("DomainName").asText()).isEqualTo("push.example.com");
            assertThat(body.path("AppName").asText()).isEqualTo("live");

            ListAppender<ILoggingEvent> logs = capture();
            server.respond(500, "{\"Response\":{\"Error\":{\"Code\":\"InternalError\"},\"RequestId\":\"r\"}}");
            assertThatCode(() -> provider.stopStream("room-f4a1b2c3-1")).doesNotThrowAnyException();
            server.respond(502, "<html>bad gateway</html>");
            assertThatCode(() -> provider.stopStream("room-f4a1b2c3-1")).doesNotThrowAnyException();
            assertThat(logs.list).hasSize(2).allSatisfy(logged -> {
                assertThat(logged.getLevel()).isEqualTo(Level.WARN);
                assertThat(logged.getFormattedMessage()).contains("DropLiveStream").doesNotContain("test-secret-key");
            });
            assertThat(logs.list.get(0).getFormattedMessage()).contains("InternalError");
        }
        // 连不上也只记日志。
        TencentCloudApiClient unreachable = new TencentCloudApiClient(new TencentCloudApiClient.Service(
                java.net.URI.create("http://127.0.0.1:1"), "live", "2018-08-01", null), CREDENTIALS, objectMapper,
                Clock.systemUTC());
        assertThatCode(() -> new TencentLiveStreamProvider(properties(""), unreachable, objectMapper, clock)
                .stopStream("room-x")).doesNotThrowAnyException();
    }

    @Test
    void choosingTencentWithAMissingSettingFailsAndNamesOnlyTheSetting() {
        MockEnvironment production = new MockEnvironment();
        TencentLiveStreamProperties incomplete = new TencentLiveStreamProperties("AKIDtest000000000001", "", "",
                "play.example.com", null, "secret-push-key", null, "", null);

        assertThatThrownBy(() -> LiveStreamConfiguration.choose(production, objectMapper, "tencent", incomplete, clock))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("LIVE_TENCENT_SECRET_KEY")
                .hasMessageContaining("LIVE_TENCENT_PUSH_DOMAIN")
                .hasMessageContaining("LIVE_TENCENT_CALLBACK_KEY")
                .hasMessageNotContaining("LIVE_TENCENT_PLAY_DOMAIN")
                .hasMessageNotContaining("LIVE_TENCENT_PLAY_KEY")
                .hasMessageNotContaining("secret-push-key")
                .hasMessageNotContaining("AKIDtest");
        assertThat(LiveStreamConfiguration.choose(production, objectMapper, "tencent", properties(""), clock))
                .isInstanceOf(TencentLiveStreamProvider.class);
        assertThat(properties("x").toString()).doesNotContain("test-secret-key", "testkey", "cbkey");
        assertThat(incomplete.appName()).isEqualTo("live");
        assertThat(incomplete.urlTtl()).isEqualTo(Duration.ofHours(24));
        // dev 的 fake 和默认的“不可用”不变。
        MockEnvironment dev = new MockEnvironment();
        dev.setActiveProfiles("dev");
        assertThat(LiveStreamConfiguration.choose(dev, objectMapper, "fake", incomplete, clock))
                .isInstanceOf(FakeLiveStreamProvider.class);
        assertThat(LiveStreamConfiguration.choose(production, objectMapper, "none", incomplete, clock))
                .isInstanceOf(LiveStreamConfiguration.UnavailableLiveStreamProvider.class);
    }

    private static ListAppender<ILoggingEvent> capture() {
        Logger logger = (Logger) LoggerFactory.getLogger(TencentLiveStreamProvider.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        return appender;
    }

    private static void assertRejected(TencentLiveStreamProvider provider, String body) {
        assertThatThrownBy(() -> provider.verifyCallback(Map.of(), body)).isInstanceOfSatisfying(LiveException.class,
                rejected -> assertThat(rejected.error()).isEqualTo(Error.CALLBACK_REJECTED));
    }
}
