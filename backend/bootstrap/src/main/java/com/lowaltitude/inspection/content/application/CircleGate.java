package com.lowaltitude.inspection.content.application;

import com.lowaltitude.inspection.ops.common.OpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** 生产环境须显式开放。停发时保留读取、举报、拉黑、撤帖和运营处置。 */
@Configuration(proxyBeanMethods = false)
class CircleGate implements WebMvcConfigurer, HandlerInterceptor {
    static final String POSTING = "${circle.post-enabled:false}";
    static final String CHAT = "${circle.chat-enabled:false}";
    private final boolean enabled;
    private final boolean posting;

    CircleGate(@Value("${circle.enabled:false}") boolean enabled, @Value(POSTING) boolean posting) {
        this.enabled = enabled;
        this.posting = posting;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns("/api/v1/circle/**", "/api/v1/ops/circle/**",
                "/api/v1/ops/content/circle", "/api/v1/ops/content/circle/**");
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        response.setHeader("Cache-Control","private, no-store");
        if (!enabled) throw new ContentNotFoundException();
        if (!posting && "POST".equals(request.getMethod()) && handler instanceof org.springframework.web.method.HandlerMethod method
                && method.getBeanType()==CircleMediaController.class && !"true".equalsIgnoreCase(request.getParameter("privateMessage")))
            throw Error.PAUSED.failure();
        return true;
    }

    enum Error implements OpsError {
        PAUSED(403,"当前暂停发布，请稍后再试"),
        CHANGED(409,"内容已变化，请刷新后重试"),
        BANNED(403,"该圈内身份已被限制发言"),
        CONTACT(422,"请勿公开联系方式或外部链接"),
        FREQUENT(429,"操作过于频繁，请稍后再试"),
        CONFIRM(422,"请先确认公开圈内资料");

        private final int status;
        private final String message;
        Error(int status,String message) { this.status=status; this.message=message; }
        public int httpStatus() { return status; }
        public String code() { return "CIRCLE_"+name(); }
        public String message() { return message; }
        OpsException failure() { return new OpsException(this); }
    }
}
