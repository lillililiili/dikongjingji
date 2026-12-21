package com.lowaltitude.inspection.bootstrap.infrastructure;

import java.util.concurrent.atomic.AtomicBoolean;

import com.lowaltitude.inspection.trade.application.TradeLogisticsService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public final class TradeLogisticsJob {
    private static final Logger LOG = LoggerFactory.getLogger(TradeLogisticsJob.class);
    private final ObjectProvider<TradeLogisticsService> services;
    private final AtomicBoolean busy = new AtomicBoolean();
    private boolean registered;

    public TradeLogisticsJob(ObjectProvider<TradeLogisticsService> services) {
        this.services = services;
    }

    @Scheduled(fixedDelay = 5000, initialDelay = 10000)
    public void run() {
        var service = services.getIfAvailable();
        if (service == null || !service.enabled() || !busy.compareAndSet(false, true)) return;
        // 不让承运商的网络耗时阻塞同一调度线程上的交易任务。
        Thread.startVirtualThread(() -> {
            try {
                if (!registered) {
                    service.registerTrialOrders();
                    registered = true;
                }
                service.dispatchOne();
            } catch (RuntimeException failure) {
                LOG.warn("Shipment tracking job will retry");
            } finally {
                busy.set(false);
            }
        });
    }
}
