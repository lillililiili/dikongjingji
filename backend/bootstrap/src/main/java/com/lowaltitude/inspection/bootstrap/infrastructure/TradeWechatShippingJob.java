package com.lowaltitude.inspection.bootstrap.infrastructure;

import java.time.Clock;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicBoolean;

import com.lowaltitude.inspection.bootstrap.security.WechatMiniAppClient;
import com.lowaltitude.inspection.bootstrap.security.WechatMiniAppProperties;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeWechatShippingMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(prefix = "trade.wechat", name = {"enabled", "shipping-enabled"}, havingValue = "true")
public final class TradeWechatShippingJob {
    private static final Logger LOG = LoggerFactory.getLogger(TradeWechatShippingJob.class);
    private static final long[] RETRY_SECONDS = {60, 300, 900, 3600, 10800, 21600};
    private final AtomicBoolean busy = new AtomicBoolean();
    private final TradeWechatShippingMapper mapper;
    private final String appId;
    private final WechatOrderShipping api;
    private final Clock clock = Clock.systemUTC();
    private Instant checkAfter = Instant.MIN;
    private boolean managed;

    public TradeWechatShippingJob(TradeWechatShippingMapper mapper, WechatMiniAppClient client,
                                  WechatMiniAppProperties mini, TradeWechatPayProperties pay) {
        this.mapper = mapper;
        this.appId = mini.trimmedAppId();
        if (!mini.isConfigured() || !appId.equals(pay.miniappAppid() == null ? "" : pay.miniappAppid().trim())) {
            throw new IllegalStateException("Wechat shipping requires matching payment and mini-program credentials");
        }
        this.api = new WechatOrderShipping(client, clock);
    }

    @Scheduled(initialDelay = 15000, fixedDelay = 5000)
    public void run() {
        if (!busy.compareAndSet(false, true)) return;
        Thread.startVirtualThread(() -> {
            try {
                dispatch();
            } catch (RuntimeException failure) {
                LOG.warn("WeChat shipping job interrupted, will retry ({})", failure.getClass().getSimpleName());
            } finally {
                busy.set(false);
            }
        });
    }

    void dispatch() {
        if (!clock.instant().isBefore(checkAfter)) {
            managed = false;
            checkAfter = clock.instant().plusSeconds(300);
            try {
                managed = api.managed(appId);
                if (!managed) LOG.warn("WeChat order management is not enabled, uploads paused");
            } catch (WechatOrderShipping.Failure error) {
                LOG.warn("WeChat order management check failed ({})", error.getMessage());
            }
        }
        if (!managed) return;
        var task = mapper.claim();
        if (task == null) return;
        String result;
        boolean retry = false;
        try {
            result = api.upload(task);
        } catch (WechatOrderShipping.Failure failure) {
            result = failure.getMessage();
            retry = failure.retry;
        } catch (RuntimeException failure) {
            result = "REQUEST_FAILED";
            retry = true;
        }
        Instant next = retry && task.attempts() <= RETRY_SECONDS.length
                ? clock.instant().plusSeconds(RETRY_SECONDS[task.attempts() - 1]) : null;
        mapper.finish(task, result, next);
        if (!"UPLOADED".equals(result) && !"ALREADY_UPLOADED".equals(result) && !"REFUNDED".equals(result)) {
            LOG.warn("WeChat shipping order={} result={} next={}", task.orderId(), result, next);
        }
    }
}
