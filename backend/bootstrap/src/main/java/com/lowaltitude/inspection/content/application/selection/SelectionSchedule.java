package com.lowaltitude.inspection.content.application.selection;

import jakarta.annotation.PreDestroy;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** 只占用专用单线程，云端超时不能拖延订单和其他 Spring 定时任务。 */
@Component
@ConditionalOnProperty(name={"content.ai.enabled","spring.datasource.url"})
class SelectionSchedule {
    private static final Logger LOG = LoggerFactory.getLogger(SelectionSchedule.class);
    private final SelectionDesk desk;
    private final SelectionWorker worker;
    private final LicensedFeed feed;
    private final boolean scheduled;
    private final AtomicBoolean busy = new AtomicBoolean();
    private final ExecutorService executor = Executors.newSingleThreadExecutor(
            Thread.ofPlatform().name("content-selection").daemon().factory());

    SelectionSchedule(SelectionDesk desk, SelectionWorker worker, LicensedFeed feed,
                      @Value("${content.ai.scheduled:false}") boolean scheduled) {
        this.desk = desk;
        this.worker = worker;
        this.feed = feed;
        this.scheduled = scheduled;
    }

    @Scheduled(cron="0 0 6,10,14,18 * * *",zone="Asia/Shanghai")
    void queue() {
        if (scheduled && desk.ready()) desk.enqueue(null);
    }

    @Scheduled(fixedDelay=15000)
    void dispatch() {
        if (!desk.ready() || !busy.compareAndSet(false,true)) return;
        executor.execute(() -> {
            try {
                worker.cleanup();
                boolean pull = false;
                // 先让同批已核权供稿匹配到检索线索，再按转载、原图、普通稿顺序认领。
                for (int i=0;i<20 && !Thread.currentThread().isInterrupted();i++) {
                    if (!worker.searchOne()) break;
                    pull = true;
                }
                if (pull && !Thread.currentThread().isInterrupted()) feed.pull();
                for (int i=0;i<20 && !Thread.currentThread().isInterrupted();i++) {
                    if (!worker.processOne()) break;
                }
            } catch (RuntimeException failure) {
                LOG.warn("选稿任务未完成，{}",failure.getClass().getSimpleName());
            } finally {
                busy.set(false);
            }
        });
    }

    @PreDestroy
    void stop() { executor.shutdownNow(); }
}
