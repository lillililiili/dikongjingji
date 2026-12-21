package com.lowaltitude.inspection.trade.application;

import java.util.UUID;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public final class TradeLogisticsController {
    private final ObjectProvider<TradeLogisticsService> services;

    public TradeLogisticsController(ObjectProvider<TradeLogisticsService> services) {
        this.services = services;
    }

    public record Receipt(boolean result, String returnCode, String message) {}
    private static final Receipt REJECT = new Receipt(false, "500", "rejected");
    private static final Receipt OK = new Receipt(true, "200", "ok");

    @PostMapping(value = "/api/v1/trade/logistics/kuaidi100/{subscriptionId}",
            consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    public Receipt receive(@PathVariable UUID subscriptionId, HttpServletRequest request) {
        var service = services.getIfAvailable();
        if (service == null || !service.enabled() || request.getQueryString() != null
                || request.getContentLengthLong() > 512 * 1024) return REJECT;
        try {
            String[] signatures = request.getParameterValues("sign");
            String[] params = request.getParameterValues("param");
            if (signatures == null || signatures.length != 1 || params == null || params.length != 1) return REJECT;
            return service.receive(subscriptionId, params[0], signatures[0]) ? OK : REJECT;
        } catch (RuntimeException failure) {
            // 不能提前确认；上游会重发。禁止把表单或带参数的异常写入日志。
            return REJECT;
        }
    }
}
