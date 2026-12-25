package com.lowaltitude.inspection.bootstrap.security;

import java.util.Map;
import java.util.Set;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** 使用 Spring 匹配后的路由模板。新增加的工作台业务未登记前拒绝访问，原控制器仍校验角色和对象归属。 */
@Configuration(proxyBeanMethods = false)
public class WorkbenchAuthorization implements WebMvcConfigurer, HandlerInterceptor {
    private static final String PREFIX = "/api/v1/provider/";
    private final WorkbenchAccess access;

    public WorkbenchAuthorization(WorkbenchAccess access) { this.access = access; }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this);
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        String pattern = String.valueOf(request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE));
        if (pattern.contains("{scope:ops|provider}") &&
                request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE) instanceof Map<?, ?> vars
                && "provider".equals(vars.get("scope"))) {
            pattern = pattern.replace("{scope:ops|provider}", "provider");
        }
        if (pattern.startsWith(PREFIX) || pattern.startsWith("/api/v1/checkin-workbench")
                || pattern.equals("/api/v1/activity-checkins") || pattern.equals("/api/v1/venue-checkins")) {
            access.require(permits(pattern, Set.copyOf(access.enabled())));
        }
        return true;
    }

    static boolean permits(String pattern, Set<String> kinds) {
        if (pattern.startsWith("/api/v1/checkin-workbench")) {
            return kinds.contains("ACTIVITY_ORGANIZER") || kinds.contains("VENUE_OPERATOR");
        }
        if (pattern.equals("/api/v1/activity-checkins")) return kinds.contains("ACTIVITY_ORGANIZER");
        if (pattern.equals("/api/v1/venue-checkins")) return kinds.contains("VENUE_OPERATOR");
        if (!pattern.startsWith(PREFIX)) return false;
        String route = pattern.substring(PREFIX.length());
        if (route.equals("trade/merchant-account")) return !kinds.isEmpty();
        if (route.equals("workbench/pending")) return true; // 分业务过滤统计
        return switch (route.split("/", 2)[0]) {
            case "organization", "staff", "online-duration" -> true; // 未入驻完成的机构可补资料、申请身份；机构管理员管员工与看团队时长
            case "catalog", "mall", "rental-orders", "rental-inquiries", "trade", "courses" ->
                    kinds.contains("MERCHANT");
            case "inspection", "pro-services", "profile", "pilots", "service-orders", "demands" ->
                    kinds.contains("SERVICE_PROVIDER");
            case "activities", "activity-sessions", "activity-enrollments", "activity-tickets", "activity-map" ->
                    kinds.contains("ACTIVITY_ORGANIZER");
            case "venues", "venue-bookings" -> kinds.contains("VENUE_OPERATOR");
            case "media", "conversations" -> !kinds.isEmpty();
            default -> false;
        };
    }
}
