package com.lowaltitude.inspection.bootstrap.security;

import java.io.IOException;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.List;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

import com.lowaltitude.inspection.bootstrap.api.ApiError;
import com.lowaltitude.inspection.identity.domain.AccountStatePort;
import com.lowaltitude.inspection.identity.domain.TokenVersionPort;
import com.lowaltitude.inspection.mall.application.MallImageSearchController;
import com.lowaltitude.inspection.trade.application.WechatMiniAppOpenIdResolver;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import com.nimbusds.jose.proc.SecurityContext;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

@Configuration(proxyBeanMethods = false)
@EnableMethodSecurity
@EnableConfigurationProperties({JwtProperties.class, ApiCorsProperties.class, WechatMiniAppProperties.class})
public class SecurityConfiguration {

    @Bean
    WechatMiniAppClient wechatMiniAppClient(WechatMiniAppProperties properties, ObjectMapper objectMapper) {
        return new WechatMiniAppClient(properties, objectMapper, Clock.systemUTC());
    }

    @Bean
    WechatMiniAppPhoneResolver wechatMiniAppPhoneResolver(WechatMiniAppClient client) {
        return new HttpWechatMiniAppPhoneResolver(client);
    }

    @Bean
    WechatMiniAppOpenIdResolver wechatMiniAppOpenIdResolver(WechatMiniAppProperties properties, ObjectMapper objectMapper) {
        return new HttpWechatMiniAppOpenIdResolver(properties, objectMapper);
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    JwtEncoder jwtEncoder(JwtProperties properties) {
        return new NimbusJwtEncoder(new ImmutableSecret<SecurityContext>(hmacKey(properties)));
    }

    @Bean
    JwtDecoder jwtDecoder(JwtProperties properties, TokenVersionPort tokenVersionPort, AccountStatePort accountState) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(hmacKey(properties))
                .macAlgorithm(MacAlgorithm.HS256)
                .build();
        OAuth2TokenValidator<Jwt> validator = new DelegatingOAuth2TokenValidator<>(
                JwtValidators.createDefault(), new IdentityClaimsJwtValidator(tokenVersionPort, accountState)
        );
        decoder.setJwtValidator(validator);
        return decoder;
    }

    @Bean
    SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            JwtDecoder jwtDecoder,
            ObjectMapper objectMapper,
            CorsConfigurationSource corsConfigurationSource
    ) throws Exception {
        http
                .csrf(AbstractHttpConfigurer::disable)
                .cors(cors -> cors.configurationSource(corsConfigurationSource))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(authorize -> authorize
                        .requestMatchers("/api/v1/auth/login", "/actuator/health").permitAll()
                        // The upgrade atomically redeems a short-lived ticket issued by the authenticated POST.
                        .requestMatchers(HttpMethod.GET, "/api/v1/support/realtime/ws").permitAll()
                        // 续期和退出登录凭刷新令牌，不要访问令牌（续期时它通常已过期）。
                        .requestMatchers(HttpMethod.POST,
                                "/api/v1/auth/refresh",
                                "/api/v1/auth/logout").permitAll()
                        // S5-8 手机号验证码登录（发码、登录）：不登录；频率和错误次数由身份模块限制。
                        .requestMatchers(HttpMethod.POST,
                                "/api/v1/auth/sms-codes",
                                "/api/v1/auth/phone-login",
                                "/api/v1/auth/wechat-miniapp/phone-login",
                                "/api/v1/auth/phone-password-login",
                                "/api/v1/auth/password-reset-codes",
                                "/api/v1/auth/password-reset").permitAll()
                        // 商家自助入驻（发码、申请）：不登录；验证码频率和错误次数由身份模块限制（OrganizationSignupService）。
                        .requestMatchers(HttpMethod.POST,
                                "/api/v1/organization-signups/sms-codes",
                                "/api/v1/organization-signups").permitAll()
                        // 个人信息导出的文件：不带登录头，靠一次性的短时效下载凭据（PersonalDataExportService.download）。
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/account/data-exports/*/file").permitAll()
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/inspection/portal",
                                "/api/v1/inspection/filters",
                                "/api/v1/inspection/services",
                                "/api/v1/inspection/services/*",
                                "/api/v1/inspection/discovery",
                                "/api/v1/platform/weather/current").permitAll()
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/platform/cities",
                                "/api/v1/platform/map-places",
                                "/api/v1/platform/map/search", "/api/v1/platform/map/regeo", "/api/v1/platform/map/preview",
                                "/api/v1/platform/agreements/*").permitAll()
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/activities",
                                "/api/v1/activities/*",
                        "/api/v1/contests/event", "/api/v1/contest-files/*",
                        "/api/v1/societies", "/api/v1/societies/*").permitAll()
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/experiences",
                                // S5-4：一个体验项目的模板和试用时长，公开只读；体验记录走下面的 authenticated()。
                                "/api/v1/experiences/*",
                                "/api/v1/venues",
                                "/api/v1/venues/*",
                                "/api/v1/venues/*/sessions",
                                "/api/v1/venues/*/devices",
                                // R6-2 先体验：商品能在哪体验，公开只读。
                                "/api/v1/experience/product-experiences").permitAll()
                        .requestMatchers(HttpMethod.POST, MallImageSearchController.PATH).permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/platform/wechat/js-sdk").permitAll()
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/mall/products",
                                "/api/v1/mall/products/*",
                                // S5-2 商家主页：公开只读。
                                "/api/v1/mall/merchants/*",
                                // 开发环境回读运营端上传的商品图片（只在配置了本机目录时有这个接口）。
                                "/api/v1/mall/media/products/*",
                                // 开发、现场演示环境公开读运营端素材（只有 dev profile 有这个接口）。
                                "/api/v1/dev/ops-media/*").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/home/recommend", "/api/v1/home/carousel",
                                "/api/v1/media/thumb/*/*/*",
                                "/api/v1/dev-media/*/*/*").permitAll()
                        .requestMatchers(HttpMethod.HEAD, "/api/v1/media/thumb/*/*/*",
                                "/api/v1/dev-media/*/*/*").permitAll()
                        // 服务订单交付文件的短时下载链接（S4-3）：令牌本身就是授权，10 分钟内有效，浏览器直接打开。
                        .requestMatchers(HttpMethod.GET, "/api/v1/service-order-files/*").permitAll()
                        // 全局搜索（S5-1）：公开只读。
                        .requestMatchers(HttpMethod.GET, "/api/v1/search").permitAll()
                        // 四类专业服务的目录、详情和服务商主页（F2）：公开只读。
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/pro-services",
                                "/api/v1/pro-services/*",
                                "/api/v1/providers/*").permitAll()
                        // 发现页的图文内容（H1）公开只读。
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/content/feed",
                                "/api/v1/content/articles/*",
                                "/api/v1/content/articles/*/engagement",
                                "/api/v1/content/social/stats",
                                "/api/v1/content/social/author",
                                "/api/v1/content/social/comments",
                                // R6-3 相关内容：提到某个对象的图文，公开只读。
                                "/api/v1/content/related",
                                // 1.2.0 视频详情、视频流和评论列表：不登录也能看；带了令牌就按登录的人给“我点过赞”等。
                                // 点赞、关注、发评论、举报和隐藏评论走下面的 authenticated()。
                                "/api/v1/content/videos",
                                "/api/v1/content/videos/*",
                                "/api/v1/content/videos/*/author-videos",
                                "/api/v1/content/videos/*/comments",
                                // 1.5.0 用分享口令找视频。
                                "/api/v1/content/share-codes/*").permitAll()
                        // 1.5.0 取视频的分享口令：不登录也能分享。
                        .requestMatchers(HttpMethod.PUT, "/api/v1/content/videos/*/share-code").permitAll()
                        // 课程（S5-5）：列表、线上课详情、试听公开只读；“我和这门课”、购买、学习、退款走下面的 authenticated()。
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/courses",
                                "/api/v1/courses/*",
                                "/api/v1/course-trials").permitAll()
                        // 系统通知（S5-9）的详情和“协议有更新”：公开只读，公告不含个人信息，协议页登录前也要显示。
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/system-notices/*").permitAll()
                        .requestMatchers(HttpMethod.POST,
                                "/api/v1/platform/cities/*/search-selections").permitAll()
                        // 只公开订阅回调的 POST，按订阅盐验签；买家物流读取沿用登录与订单归属检查。
                        .requestMatchers(HttpMethod.POST, "/api/v1/trade/logistics/kuaidi100/*").permitAll()
                        // 微信支付回调：不登录，靠微信支付公钥验签（TradeWechatNotificationController）。
                        .requestMatchers(HttpMethod.POST,
                                "/api/v1/trade/channels/wechat/notifications").permitAll()
                        // 圈内匿名读取只允许公开内容，详情和媒体仍逐条校验可见性。
                        .requestMatchers(HttpMethod.GET, "/api/v1/circle/feed", "/api/v1/circle/post",
                                "/api/v1/circle/profile", "/api/v1/circle/media/*").permitAll()
                        .requestMatchers("/api/v1/crew/**").authenticated()
                        .requestMatchers("/api/v1/circle/**").hasAnyRole("CUSTOMER", "PROVIDER_PILOT")
                        .requestMatchers(HttpMethod.GET, "/api/v1/partners/home").permitAll()
                        .requestMatchers("/api/v1/partners/**").hasRole("CUSTOMER")
                        .requestMatchers("/api/v1/ops/partners/**").hasRole("PLATFORM_OPERATOR")
                        // 运营端（S3-1）：只给平台运营和平台客服；具体接口再由各 ops 控制器经 OpsActors 收紧到其中一个角色。
                        .requestMatchers("/api/v1/ops/**").hasAnyRole("PLATFORM_OPERATOR", "PLATFORM_SUPPORT")
                        .requestMatchers("/api/v1/pilot/**").hasRole("PROVIDER_PILOT")
                        .requestMatchers(HttpMethod.GET,"/api/v1/auth/me").authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/v1/presence/heartbeat", "/api/v1/presence/leave").authenticated()
                        // Dedicated work credentials cannot bind a personal phone, request closure, or use other customer commands.
                        .anyRequest().access(new org.springframework.security.web.access.expression.WebExpressionAuthorizationManager(
                                "isAuthenticated() and !hasRole('PROVIDER_PILOT')"))
                )
                .exceptionHandling(errors -> errors
                        .authenticationEntryPoint((request, response, exception) ->
                                writeApiError(response, objectMapper, HttpServletResponse.SC_UNAUTHORIZED,
                                        "COMMON_UNAUTHORIZED", "请先登录"))
                        .accessDeniedHandler((request, response, exception) ->
                                writeApiError(response, objectMapper, HttpServletResponse.SC_FORBIDDEN,
                                        "COMMON_FORBIDDEN", "无权限访问"))
                )
                .oauth2ResourceServer(resourceServer -> resourceServer
                        .authenticationEntryPoint((request, response, exception) ->
                                writeApiError(response, objectMapper, HttpServletResponse.SC_UNAUTHORIZED,
                                        "COMMON_UNAUTHORIZED", "请先登录"))
                        .jwt(jwt -> jwt.decoder(jwtDecoder).jwtAuthenticationConverter(jwtAuthenticationConverter()))
                );
        return http.build();
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource(ApiCorsProperties properties) {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOrigins(properties.allowedOrigins());
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of(
                "Authorization",
                "Content-Type",
                "Idempotency-Key",
                "X-Circle-Identity",
                "X-Circle-Grant",
                "Range",
                "If-Match",
                "X-Request-Id"));
        configuration.setExposedHeaders(List.of("X-Request-Id", "Content-Range", "Accept-Ranges"));
        configuration.setAllowCredentials(false);
        configuration.setMaxAge(600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", configuration);
        return source;
    }

    private JwtAuthenticationConverter jwtAuthenticationConverter() {
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(jwt -> {
            List<GrantedAuthority> authorities = new ArrayList<>();
            stringCollectionClaim(jwt, "roles").forEach(role ->
                    authorities.add(new SimpleGrantedAuthority("ROLE_" + role)));
            stringCollectionClaim(jwt, "permissions").forEach(permission ->
                    authorities.add(new SimpleGrantedAuthority(permission)));
            return authorities;
        });
        return converter;
    }

    private List<String> stringCollectionClaim(Jwt jwt, String claimName) {
        Object claim = jwt.getClaims().get(claimName);
        if (!(claim instanceof Collection<?> values)) {
            return List.of();
        }
        return values.stream()
                .filter(String.class::isInstance)
                .map(String.class::cast)
                .toList();
    }

    private SecretKey hmacKey(JwtProperties properties) {
        String encodedSecret = properties.hmacBase64Secret();
        if (encodedSecret == null || encodedSecret.isBlank()) {
            throw new IllegalStateException("security.jwt.hmac-base64-secret must be configured");
        }
        byte[] secret;
        try {
            secret = Base64.getDecoder().decode(encodedSecret);
        } catch (IllegalArgumentException exception) {
            throw new IllegalStateException("security.jwt.hmac-base64-secret must be valid Base64", exception);
        }
        if (secret.length < 32) {
            throw new IllegalStateException("security.jwt.hmac-base64-secret must decode to at least 32 bytes");
        }
        return new SecretKeySpec(secret, "HmacSHA256");
    }

    private void writeApiError(
            HttpServletResponse response,
            ObjectMapper objectMapper,
            int status,
            String code,
            String message
    ) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        objectMapper.writeValue(response.getOutputStream(), new ApiError(code, message, java.util.UUID.randomUUID().toString()));
    }
}
