package com.lowaltitude.inspection.trade.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import com.lowaltitude.inspection.trade.application.TradeLogistics.Sync;
import com.lowaltitude.inspection.trade.infrastructure.kuaidi100.Kuaidi100Client;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeLogisticsMapper;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeLogisticsMapper.Task;
import org.junit.jupiter.api.Test;

class TradeLogisticsServiceTest {
    private final UUID order = UUID.randomUUID();
    private final TradeLogisticsMapper mapper = mock(TradeLogisticsMapper.class);
    private final Kuaidi100Client client = mock(Kuaidi100Client.class);
    private final Clock clock = Clock.fixed(Instant.parse("2026-12-21T01:23:45Z"), ZoneOffset.UTC);

    @Test
    void cannotSendWithoutAnExplicitlyAuthorizedOrderAndCredentials() {
        var disabled = new TradeLogisticsService(mapper, client, Set.of(order), clock);
        disabled.dispatchOne();
        disabled.enqueue(order, "中通快递", "TEST123456");
        assertThat(disabled.receive(order, "{}", "0".repeat(32))).isFalse();
        when(client.configured()).thenReturn(true);
        var trial = new TradeLogisticsService(mapper, client, Set.of(order), clock);
        trial.enqueue(UUID.randomUUID(), "中通快递", "TEST123456");
        trial.enqueue(order, "其他公司", "TEST123456");
        trial.enqueue(order, "中通快递", "短号");
        verifyNoInteractions(mapper);
        trial.enqueue(order, "中通快递", "TEST123456");
        verify(mapper).enqueue(eq(order), any(UUID.class), any(UUID.class), eq("zhongtong"));
        var tooMany = Stream.generate(UUID::randomUUID).limit(101).collect(Collectors.toSet());
        assertThatThrownBy(() -> new TradeLogisticsService(mapper, client, tooMany, clock))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void retryIsBoundedAndDoesNotResendOnQuotaFailure() {
        when(client.configured()).thenReturn(true);
        var trial = new TradeLogisticsService(mapper, client, Set.of(order), clock);
        Task first = task(1);
        Task second = task(2);
        Task last = task(3);
        Task quota = task(1);
        when(mapper.claim(Set.of(order))).thenReturn(first, second, last, quota);
        when(client.subscribe(any())).thenReturn(Sync.FAILED, Sync.FAILED, Sync.FAILED, Sync.DISABLED);
        for (int n = 0; n < 4; n++) trial.dispatchOne();
        verify(mapper).dispatched(first, Sync.FAILED, clock.instant().plusSeconds(60));
        verify(mapper).dispatched(second, Sync.FAILED, clock.instant().plusSeconds(300));
        verify(mapper).dispatched(last, Sync.FAILED, null);
        verify(mapper).dispatched(quota, Sync.DISABLED, null);
    }

    private Task task(int attempt) {
        return new Task(order, UUID.randomUUID(), UUID.randomUUID(), "yuantong", "TEST123456",
                null, attempt, Sync.PENDING);
    }
}
