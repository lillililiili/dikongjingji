package com.lowaltitude.inspection.bootstrap.infrastructure;

import com.lowaltitude.inspection.live.application.LiveService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 每分钟结束断流超过 10 分钟没恢复的直播间（2026-11-30，LiveService.endStaleInterruptions）。
 * 测试里用 live.interruption-timeout.enabled=false 关掉。
 */
@Component
@ConditionalOnProperty(prefix = "live.interruption-timeout", name = "enabled", havingValue = "true",
        matchIfMissing = true)
public class LiveInterruptionTimeoutJob {

    private static final Logger LOGGER = LoggerFactory.getLogger(LiveInterruptionTimeoutJob.class);

    private final ObjectProvider<LiveService> live;

    public LiveInterruptionTimeoutJob(ObjectProvider<LiveService> live) {
        this.live = live;
    }

    @Scheduled(fixedDelay = 60_000, initialDelay = 45_000)
    public void endStaleInterruptions() {
        LiveService service = live.getIfAvailable();
        if (service == null) {
            return;
        }
        try {
            int ended = service.endStaleInterruptions();
            if (ended > 0) {
                LOGGER.info("Ended {} live rooms interrupted for more than 10 minutes", ended);
            }
        } catch (RuntimeException failure) {
            LOGGER.warn("Ending interrupted live rooms failed; will retry", failure);
        }
    }
}
