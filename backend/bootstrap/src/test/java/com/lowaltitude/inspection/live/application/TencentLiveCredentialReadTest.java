package com.lowaltitude.inspection.live.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.live.application.LiveStreamProvider.StreamCredentials;
import com.lowaltitude.inspection.live.infrastructure.persistence.LiveMapper;
import com.lowaltitude.inspection.live.infrastructure.persistence.LiveMapper.RoomRow;
import org.junit.jupiter.api.Test;

class TencentLiveCredentialReadTest {
    private static final Instant CREATED = Instant.parse("2026-12-01T08:00:00Z");
    private static final Instant START = CREATED.plus(Duration.ofDays(2));
    private final UUID roomId = UUID.randomUUID();
    private final UUID host = UUID.randomUUID();
    private final LiveMapper mapper = mock(LiveMapper.class);
    private final RoomRow row = mock(RoomRow.class);
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void openingAnExistingRoomTwoDaysAfterCreationRenewsTheSameStreamForTheHostAndViewer() {
        var original = tencent(CREATED, "play-test").createStream(roomId);
        storedRoom(original, "SCHEDULED");
        assertThat(expiry(original.pushUrl())).isEqualTo(CREATED.plus(Duration.ofDays(1)));
        var service = service(tencent(START, "play-test"));
        var renewed = service.hostRoom(host, roomId);
        assertThat(renewed.pushUrl()).contains("/" + original.streamId() + "?").isNotEqualTo(original.pushUrl());
        assertThat(expiry(renewed.pushUrl())).isEqualTo(START.plus(Duration.ofDays(1)));
        assertThat(service.room(roomId, "370500").playUrl()).isNull();
        assertThatThrownBy(() -> service.hostRoom(UUID.randomUUID(), roomId)).isInstanceOf(LiveException.class);

        when(row.status()).thenReturn("LIVE");
        String playing = service.room(roomId, "370500").playUrl();
        assertThat(playing).contains("/" + original.streamId() + ".m3u8?").isNotEqualTo(original.playUrl());
        assertThat(expiry(playing)).isEqualTo(expiry(renewed.pushUrl()));
        // A separate instance handles the App's next polls; the player keeps the same source.
        var later = service(tencent(START.plusSeconds(30), "play-test"));
        assertThat(later.room(roomId, "370500").playUrl()).isEqualTo(playing);
        assertThat(later.hostRooms(host, null, 1, 10).items().getFirst().pushUrl()).isEqualTo(renewed.pushUrl());
        assertThat(expiry(service(tencent(START.plus(Duration.ofDays(1)), "play-test"))
                .room(roomId, "370500").playUrl())).isAfter(expiry(playing));
    }

    @Test
    void unsignedPlaybackKeepsItsOriginalUrlAndEndedRoomsKeepOnlyTheirReplay() {
        var original = tencent(CREATED, "").createStream(roomId);
        storedRoom(original, "LIVE");
        var service = service(tencent(START, ""));
        assertThat(service.room(roomId, "370500").playUrl()).isEqualTo(original.playUrl()).doesNotContain("?");
        assertThat(expiry(service.hostRoom(host, roomId).pushUrl())).isAfter(START);
        when(row.status()).thenReturn("ENDED");
        when(row.replayUrl()).thenReturn("https://replay.example.test/recording");
        assertThat(service.hostRoom(host, roomId).pushUrl()).isNull();
        assertThat(service.room(roomId, "370500").playUrl()).isNull();
        assertThat(service.room(roomId, "370500").replayUrl()).endsWith("/recording");
    }

    @Test
    void unavailableOrDifferentProvidersKeepMetadataAndWithholdCredentials() {
        var fake = new FakeLiveStreamProvider(json, Clock.fixed(CREATED, ZoneOffset.UTC));
        var sample = fake.createStream(roomId);
        storedRoom(sample, "LIVE");
        assertThat(service(fake).room(roomId, "370500").playUrl()).isEqualTo(sample.playUrl());
        for (var provider : List.of(new LiveStreamConfiguration.UnavailableLiveStreamProvider(), tencent(START, ""))) {
            var result = service(provider).hostRoom(host, roomId);
            assertThat(result.room().roomId()).isEqualTo(roomId);
            assertThat(result.pushUrl()).isNull();
            assertThat(result.room().playUrl()).isNull();
        }
        storedRoom(tencent(CREATED, "").createStream(roomId), "LIVE");
        assertThat(service(fake).hostRoom(host, roomId).pushUrl()).isNull();
        assertThat(service(fake).room(roomId, "370500").playUrl()).isNull();
    }

    private void storedRoom(StreamCredentials credentials, String status) {
        when(row.id()).thenReturn(roomId);
        when(row.hostOrgId()).thenReturn(host);
        when(row.streamId()).thenReturn(credentials.streamId());
        when(row.pushUrl()).thenReturn(credentials.pushUrl());
        when(row.playUrl()).thenReturn(credentials.playUrl());
        when(row.status()).thenReturn(status);
        when(row.createdAt()).thenReturn(CREATED.atOffset(ZoneOffset.UTC));
        when(row.scheduledAt()).thenReturn(START.atOffset(ZoneOffset.UTC));
        when(mapper.findRoom(roomId)).thenReturn(row);
        when(mapper.findHostRooms(host, null, 10, 0)).thenReturn(List.of(row));
    }

    private LiveService service(LiveStreamProvider provider) {
        return new LiveService(mapper, provider, mock(LivePorts.Organizations.class), mock(LivePorts.Profiles.class),
                mock(LivePorts.Reminders.class), mock(LivePorts.Reports.class), mock(LivePorts.CommentFilter.class),
                mock(LivePorts.ItemReferences.class));
    }

    private TencentLiveStreamProvider tencent(Instant at, String playKey) {
        var config = new TencentLiveStreamProperties("example-id", "example-secret", "push.example.test",
                "play.example.test", "live", "push-test", playKey, "callback-test", Duration.ofHours(24));
        return TencentLiveStreamProvider.create(config, json, Clock.fixed(at, ZoneOffset.UTC));
    }

    private static Instant expiry(String url) {
        return Instant.ofEpochSecond(Long.parseLong(url.substring(url.indexOf("&txTime=") + 8), 16));
    }
}
