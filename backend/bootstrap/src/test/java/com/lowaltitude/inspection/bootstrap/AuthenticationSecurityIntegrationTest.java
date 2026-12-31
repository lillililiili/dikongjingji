package com.lowaltitude.inspection.bootstrap;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.IdentityAccount;
import com.lowaltitude.inspection.identity.domain.IdentityAccountPort;
import com.lowaltitude.inspection.identity.domain.IdentityProfile;
import com.lowaltitude.inspection.identity.domain.IdentityProfilePort;
import com.lowaltitude.inspection.identity.domain.IdentityAccountStatus;
import com.lowaltitude.inspection.identity.domain.PermissionCode;
import com.lowaltitude.inspection.identity.domain.TokenVersionPort;
import com.lowaltitude.inspection.bootstrap.security.InMemoryRefreshTokenPort;
import com.lowaltitude.inspection.activity.application.ActivityCatalogReadService;
import com.lowaltitude.inspection.activity.application.ActivityEnrollmentService;
import com.lowaltitude.inspection.experience.application.ExperienceCatalogReadService;
import com.lowaltitude.inspection.mall.application.MallCatalogReadService;
import com.lowaltitude.inspection.mall.application.MallCartService;
import com.lowaltitude.inspection.account.application.AccountAddressService;
import com.lowaltitude.inspection.trade.application.TradeOrderService;
import com.lowaltitude.inspection.trade.application.TradePaymentService;
import com.lowaltitude.inspection.trade.application.TradeChannelCheckService;
import com.lowaltitude.inspection.trade.application.TradeReconciliationService;
import com.lowaltitude.inspection.trade.application.TradeRefundService;
import com.lowaltitude.inspection.notification.application.NotificationService;
import com.lowaltitude.inspection.application.city.CityDirectoryReadService;
import com.lowaltitude.inspection.application.reservation.InspectionServiceCatalogReadService;
import com.lowaltitude.inspection.application.reservation.ReservationApplicationService;
import com.lowaltitude.inspection.application.reservation.CustomerReservationQueryService;
import com.lowaltitude.inspection.application.serviceflow.DeliveryApplicationService;
import com.lowaltitude.inspection.application.serviceflow.OrderApplicationService;
import com.lowaltitude.inspection.application.serviceflow.PlanApplicationService;
import com.lowaltitude.inspection.support.application.MockSupportRealtimeStorage;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.test.web.servlet.MockMvc;

@MockSupportRealtimeStorage
@SpringBootTest
@AutoConfigureMockMvc
@MockBean({
        com.lowaltitude.inspection.application.reservation.InspectionDemandBookingService.class,
        com.lowaltitude.inspection.infrastructure.persistence.PlatformMapPlaceMapper.class,
        com.lowaltitude.inspection.support.infrastructure.persistence.AgreementMapper.class,
        // S3-1 运营端
        com.lowaltitude.inspection.application.city.CityOperationsService.class,
        com.lowaltitude.inspection.identity.application.OrganizationOnboardingService.class,
        com.lowaltitude.inspection.identity.application.OrganizationSignupService.class,
        com.lowaltitude.inspection.identity.application.ProviderStaffService.class,
        com.lowaltitude.inspection.identity.application.presence.PresenceService.class,
        com.lowaltitude.inspection.identity.application.presence.OnlineDurationQueryService.class,
        com.lowaltitude.inspection.mall.application.MerchantCatalogService.class,
        com.lowaltitude.inspection.mall.application.MallImageSearchService.class,
        // S3-1 第二部分：商品与供给、收款账户、批量导入
        com.lowaltitude.inspection.mall.application.MallCatalogOpsService.class,
        com.lowaltitude.inspection.mall.application.MallMerchantService.class,
        com.lowaltitude.inspection.trade.application.TradeAftersaleService.class,
        com.lowaltitude.inspection.trade.application.OpsMerchantAccountService.class,
        com.lowaltitude.inspection.trade.application.OpsOrderLookupService.class,
        com.lowaltitude.inspection.identity.application.account.OpsUserLookupService.class,
        com.lowaltitude.inspection.ops.dashboard.OpsDashboardService.class,
        com.lowaltitude.inspection.ops.dashboard.ProviderWorkbenchPendingService.class,
        com.lowaltitude.inspection.opsimport.application.OpsImportService.class,
        com.lowaltitude.inspection.activity.application.ops.ActivityOpsService.class,
        com.lowaltitude.inspection.experience.application.ops.VenueOpsService.class,
        com.lowaltitude.inspection.content.application.ops.ContentOpsService.class,
        // S3-1 第三部分：巡检和专业服务目录
        com.lowaltitude.inspection.application.catalog.InspectionCatalogOpsService.class,
        com.lowaltitude.inspection.proservice.application.ProServiceOpsService.class,
        // S5-5 运营端课程
        com.lowaltitude.inspection.course.application.ops.CourseOpsService.class,
        // S5-7、S5-8 账号与企业组织（要数据库，测试里不装配）
        com.lowaltitude.inspection.identity.application.account.PhoneAccountService.class,
        com.lowaltitude.inspection.identity.application.account.LoginSessionService.class,
        com.lowaltitude.inspection.identity.application.account.AccountClosureService.class,
        com.lowaltitude.inspection.identity.application.account.PersonalDataExportService.class,
        com.lowaltitude.inspection.identity.application.account.EnterpriseService.class,
        com.lowaltitude.inspection.identity.application.OpsProcurementService.class,
        com.lowaltitude.inspection.trade.application.TradeEnterpriseAccess.class,
        PlanApplicationService.class,
        OrderApplicationService.class,
        com.lowaltitude.inspection.application.serviceflow.InspectionPaymentService.class,
        com.lowaltitude.inspection.application.serviceflow.VisitChangeService.class,
        DeliveryApplicationService.class,
        CustomerReservationQueryService.class
})
@Import({
        AuthenticationSecurityIntegrationTest.SecurityProbeConfiguration.class,
        AuthenticationSecurityIntegrationTest.TestIdentityConfiguration.class
})
class AuthenticationSecurityIntegrationTest {

    private static final String HMAC_BASE64_SECRET = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";
    private static final UUID SUBJECT_ID = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID ORGANIZATION_ID = UUID.fromString("22222222-2222-2222-2222-222222222222");

    private static final InMemoryRefreshTokenPort REFRESH_TOKENS = new InMemoryRefreshTokenPort();

    private static final java.util.concurrent.atomic.AtomicBoolean PROFILE_PRESENT =
            new java.util.concurrent.atomic.AtomicBoolean(true);

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JwtDecoder jwtDecoder;

    @Autowired
    private ApplicationContext applicationContext;

    @org.junit.jupiter.api.BeforeEach
    void configureExistingOperatorBusinesses() {
        org.mockito.Mockito.clearInvocations(
                applicationContext.getBean(com.lowaltitude.inspection.rental.application.RentalService.class),
                applicationContext.getBean(com.lowaltitude.inspection.demand.application.DemandService.class));
        var service = applicationContext.getBean(
                com.lowaltitude.inspection.identity.application.OrganizationOnboardingService.class);
        org.mockito.Mockito.when(service.effectiveBusinesses(SUBJECT_ID, ORGANIZATION_ID))
                .thenReturn(List.of("MERCHANT", "SERVICE_PROVIDER", "ACTIVITY_ORGANIZER", "VENUE_OPERATOR"));
    }

    @Test
    void currentBusinessGrantsAreCheckedOnEveryRequestEvenWithTheSameToken() throws Exception {
        var grants = applicationContext.getBean(
                com.lowaltitude.inspection.identity.application.OrganizationOnboardingService.class);
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.put("roles", List.of("PROVIDER_OPERATOR"));
        String auth = "Bearer " + signedToken(claims);
        org.mockito.Mockito.when(grants.effectiveBusinesses(SUBJECT_ID, ORGANIZATION_ID)).thenReturn(List.of("MERCHANT"));
        mockMvc.perform(get("/api/v1/auth/me").header("Authorization", auth))
                .andExpect(status().isOk()).andExpect(jsonPath("$.businessIdentities[0]").value("MERCHANT"));
        mockMvc.perform(get("/api/v1/provider/demands").header("Authorization", auth))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/provider/rental-orders").header("Authorization", auth))
                .andExpect(status().isOk());
        org.mockito.Mockito.when(grants.effectiveBusinesses(SUBJECT_ID, ORGANIZATION_ID)).thenReturn(List.of("SERVICE_PROVIDER"));
        mockMvc.perform(get("/api/v1/provider/rental-orders").header("Authorization", auth))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/provider/demands").header("Authorization", auth))
                .andExpect(status().isOk());
        org.mockito.Mockito.when(grants.effectiveBusinesses(SUBJECT_ID, ORGANIZATION_ID)).thenReturn(List.of());
        mockMvc.perform(get("/api/v1/provider/demands").header("Authorization", auth))
                .andExpect(status().isForbidden());
    }

    @Test
    void loginUsesBcryptAndIssuesJwtWithIdentityClaims() throws Exception {
        String response = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginName\":\"test-user\",\"password\":\"test-password\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andReturn()
                .getResponse()
                .getContentAsString();

        String token = com.jayway.jsonpath.JsonPath.read(response, "$.accessToken");
        Map<String, Object> claims = SignedJWT.parse(token).getJWTClaimsSet().getClaims();

        org.assertj.core.api.Assertions.assertThat(jwtDecoder.decode(token).getSubject()).isEqualTo(SUBJECT_ID.toString());
        org.assertj.core.api.Assertions.assertThat(claims)
                .containsEntry("sub", SUBJECT_ID.toString())
                .containsEntry("subjectId", SUBJECT_ID.toString())
                .containsEntry("organizationId", ORGANIZATION_ID.toString());
        org.assertj.core.api.Assertions.assertThat(((Number) claims.get("tokenVersion")).intValue()).isEqualTo(7);
        org.assertj.core.api.Assertions.assertThat(((List<?>) claims.get("roles")).contains("CUSTOMER"))
                .isTrue();
        org.assertj.core.api.Assertions.assertThat(((List<?>) claims.get("permissions"))
                .contains("inspection.reservation.create")).isTrue();
    }

    // ---- 登录续期（刷新令牌） ----

    @Test
    void loginAlsoHandsOutARefreshToken() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginName\":\"test-user\",\"password\":\"test-password\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.expiresInSeconds").value(900))
                .andExpect(jsonPath("$.refreshToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshExpiresInSeconds").value(30 * 24 * 3600))
                .andExpect(jsonPath("$.length()").value(5));
    }

    @Test
    void aRefreshTokenRenewsTheLoginWithoutAnAccessTokenAndOnlyOnce() throws Exception {
        String refreshToken = refreshTokenOf(login());

        String renewed = mockMvc.perform(post("/api/v1/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(refreshBody(refreshToken)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
        String accessToken = com.jayway.jsonpath.JsonPath.read(renewed, "$.accessToken");
        String nextRefreshToken = refreshTokenOf(renewed);
        org.assertj.core.api.Assertions.assertThat(nextRefreshToken).isNotEqualTo(refreshToken);

        // 新访问令牌能用。
        mockMvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk());
        // 旧刷新令牌重放：401，并且这次登录整串撤销，新刷新令牌也不能再用。
        mockMvc.perform(post("/api/v1/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(refreshBody(refreshToken)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        mockMvc.perform(post("/api/v1/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(refreshBody(nextRefreshToken)))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void signingOutWithdrawsTheRefreshToken() throws Exception {
        String refreshToken = refreshTokenOf(login());

        mockMvc.perform(post("/api/v1/auth/logout")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(refreshBody(refreshToken)))
                .andExpect(status().isNoContent());
        // 不认识的令牌也是 204，不透露令牌是否存在。
        mockMvc.perform(post("/api/v1/auth/logout")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(refreshBody("unknown-token")))
                .andExpect(status().isNoContent());
        mockMvc.perform(post("/api/v1/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(refreshBody(refreshToken)))
                .andExpect(status().isUnauthorized());
    }

    /** 商家自助入驻的两个接口不登录就能调；工作台的入驻资料和我的商品要登录。 */
    @Test
    void organizationSignupIsPublicButTheWorkbenchIsNot() throws Exception {
        mockMvc.perform(post("/api/v1/organization-signups/sms-codes")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phone\":\"13800001234\"}"))
                .andExpect(status().isAccepted());
        mockMvc.perform(get("/api/v1/provider/organization"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/provider/catalog/products"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void anExpiredOrUnknownRefreshTokenIsRejected() throws Exception {
        String refreshToken = refreshTokenOf(login());
        // 把库里的令牌改成已过期（时钟推进的规则见 AuthenticationServiceRefreshTest）。
        REFRESH_TOKENS.all().forEach(token -> REFRESH_TOKENS.save(new com.lowaltitude.inspection.identity.domain.RefreshTokenRecord(
                token.tokenId(), token.familyId(), token.subjectId(), token.tokenHash(), token.tokenVersion(),
                token.status(), token.issuedAt().minusSeconds(31L * 24 * 3600),
                Instant.now().minusSeconds(1), token.familyExpiresAt())));

        mockMvc.perform(post("/api/v1/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(refreshBody(refreshToken)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("登录已过期，请重新登录"));
        mockMvc.perform(post("/api/v1/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(refreshBody("A".repeat(43))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void refreshAndLogoutRejectAMissingOrOversizedToken() throws Exception {
        for (String path : List.of("/api/v1/auth/refresh", "/api/v1/auth/logout")) {
            for (String body : List.of("{}", "{\"refreshToken\":\"  \"}", refreshBody("a".repeat(129)))) {
                mockMvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(body))
                        .andExpect(status().isBadRequest())
                        .andExpect(jsonPath("$.code").value("COMMON_INVALID_ARGUMENT"));
            }
        }
    }

    @Test
    void anAccessTokenCannotBeUsedAsARefreshToken() throws Exception {
        String accessToken = com.jayway.jsonpath.JsonPath.read(login(), "$.accessToken");

        mockMvc.perform(post("/api/v1/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(refreshBody(accessToken.substring(0, Math.min(128, accessToken.length())))))
                .andExpect(status().isUnauthorized());
    }

    private String login() throws Exception {
        return mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginName\":\"test-user\",\"password\":\"test-password\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
    }

    private static String refreshTokenOf(String response) {
        return com.jayway.jsonpath.JsonPath.read(response, "$.refreshToken");
    }

    private static String refreshBody(String refreshToken) {
        return "{\"refreshToken\":\"" + refreshToken + "\"}";
    }

    @Test
    void signedInAccountReadsItsOwnProfileAndNothingElse() throws Exception {
        mockMvc.perform(get("/api/v1/auth/me")
                        .header("Authorization", "Bearer " + signedToken(List.of(), 7)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.displayName").value("测试客户"))
                .andExpect(jsonPath("$.organizationName").value("测试客户单位"))
                .andExpect(jsonPath("$.organizationType").value("CUSTOMER"))
                .andExpect(jsonPath("$.roles").isArray())
                // 2.4.0：打码手机号（没有数据库时没有）和当前身份（个人）。
                .andExpect(jsonPath("$.maskedPhone").doesNotExist())
                .andExpect(jsonPath("$.identity.type").value("PERSONAL"))
                // 资料里不带登录名、完整手机号、口令、令牌版本这类字段。
                .andExpect(jsonPath("$.businessIdentities").isEmpty())
                .andExpect(jsonPath("$.length()").value(7));
    }

    @Test
    void profileNeedsALoginAndAnAccountThatStillExists() throws Exception {
        mockMvc.perform(get("/api/v1/auth/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        // 令牌版本过期的令牌在读取资料前就被拒绝。
        mockMvc.perform(get("/api/v1/auth/me")
                        .header("Authorization", "Bearer " + signedToken(List.of(), 6)))
                .andExpect(status().isUnauthorized());

        PROFILE_PRESENT.set(false);
        try {
            mockMvc.perform(get("/api/v1/auth/me")
                            .header("Authorization", "Bearer " + signedToken(List.of(), 7)))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        } finally {
            PROFILE_PRESENT.set(true);
        }
    }

    @Test
    void loginRejectsInvalidPasswordWithApiError() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginName\":\"test-user\",\"password\":\"wrong-password\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"))
                .andExpect(jsonPath("$.message").value("用户名或密码错误"));
    }

    @Test
    void lockedAccountCannotLogIn() throws Exception {
        assertLoginIsUnauthorized("locked-user");
    }

    @Test
    void disabledAccountCannotLogIn() throws Exception {
        assertLoginIsUnauthorized("disabled-user");
    }

    @Test
    void blankLoginCredentialsUseTheInvalidArgumentApiError() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginName\":\"   \",\"password\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMON_INVALID_ARGUMENT"));
    }

    @Test
    void loginNameLongerThanContractMaximumUsesTheInvalidArgumentApiError() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginName\":\"" + "a".repeat(81) + "\",\"password\":\"test-password\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMON_INVALID_ARGUMENT"));
    }

    @Test
    void passwordLongerThanContractMaximumUsesTheInvalidArgumentApiError() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginName\":\"test-user\",\"password\":\"" + "a".repeat(257) + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMON_INVALID_ARGUMENT"));
    }

    @Test
    void malformedLoginJsonUsesTheInvalidArgumentApiError() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginName\":"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMON_INVALID_ARGUMENT"));
    }

    @Test
    void healthAndLoginArePublicButOtherRequestsRequireAuthentication() throws Exception {
        mockMvc.perform(get("/actuator/health"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/test/security/authenticated"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    @Test
    void anonymousCatalogGetIsPublicButOtherCatalogMethodsRequireAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/inspection/services")
                        .param("cityCode", "370500"))
                .andExpect(status().isOk());

        mockMvc.perform(get(
                        "/api/v1/inspection/services/33333333-3333-3333-3333-333333333333")
                        .param("cityCode", "370500"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/inspection/services"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    @Test
    void anonymousActivityReadsArePublicButOtherActivityMethodsRequireAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/activities").param("cityCode", "370500"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/activities/session-dates")
                        .param("cityCode", "370500")
                        .param("from", "2026-11-16")
                        .param("to", "2026-11-30"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/activities/a2000000-0000-4000-8000-000000000001")
                        .param("cityCode", "370500"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/activities"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        // 报名接口在 /api/v1/activity-enrollments 等路径下，都要登录；/activities 下更深的路径也不在公开白名单里。
        mockMvc.perform(get("/api/v1/activities/a2000000-0000-4000-8000-000000000001/enrollments"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    // 核销工作台（S3-3）的五个接口全部要登录；登录了但不是服务商操作员是 403（没接数据库时工作台为空也一样）。
    @Test
    void checkinWorkbenchRoutesRequireALoginAndAnOperator() throws Exception {
        String record = "/api/v1/checkin-workbench/records/ACTIVITY/a7000000-0000-4000-8000-000000000001";
        for (var request : List.of(
                get("/api/v1/checkin-workbench"),
                get("/api/v1/checkin-workbench/records"),
                get(record),
                post("/api/v1/checkin-workbench/verifications"),
                post(record + "/resolution"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
        mockMvc.perform(get("/api/v1/checkin-workbench")
                        .header("Authorization", "Bearer " + signedToken(List.of(), 7)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
    }

    // 参与人、报名、核销全部要登录：公开的只有 /api/v1/activities 下的三个读取接口。
    @Test
    void activityParticipantEnrollmentAndCheckinRoutesRequireALogin() throws Exception {
        String participant = "/api/v1/activity-participants/a4000000-0000-4000-8000-000000000002";
        String enrollment = "/api/v1/activity-enrollments/a5000000-0000-4000-8000-000000000001";

        for (var request : List.of(
                get("/api/v1/activity-participants"),
                post("/api/v1/activity-participants"),
                put(participant),
                put(participant + "/photo-use"),
                delete(participant),
                post("/api/v1/activity-enrollments"),
                get("/api/v1/activity-enrollments"),
                get(enrollment),
                post(enrollment + "/cancel"),
                post("/api/v1/activity-checkins"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
        // 过期的令牌版本和没带令牌一样。
        mockMvc.perform(get("/api/v1/activity-enrollments")
                        .header("Authorization", "Bearer " + signedToken(List.of(), 6)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    // 登录后账号、角色、机构都取自令牌：客户读自己的参与人，服务商操作员核销，互相不能越界。
    @Test
    void activityEnrollmentUsesTheSubjectRolesAndOrganizationOfTheToken() throws Exception {
        ActivityEnrollmentService enrollments = applicationContext.getBean(ActivityEnrollmentService.class);
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);
        String checkin = "{\"ticketCode\":\"ACT-7K2M-9QXD-4HTP\"}";

        mockMvc.perform(get("/api/v1/activity-participants")
                        .header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/activity-checkins")
                        .header("Authorization", "Bearer " + operatorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(checkin))
                .andExpect(status().isOk());

        // “本人”的称呼来自账号资料的显示名，不是登录名。
        org.mockito.Mockito.verify(enrollments).listParticipants(SUBJECT_ID, "测试客户", null);
        org.mockito.Mockito.verify(enrollments).checkIn(SUBJECT_ID, ORGANIZATION_ID, "ACT-7K2M-9QXD-4HTP");

        mockMvc.perform(post("/api/v1/activity-checkins")
                        .header("Authorization", "Bearer " + customerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(checkin))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        mockMvc.perform(get("/api/v1/activity-participants")
                        .header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        org.mockito.Mockito.verifyNoMoreInteractions(enrollments);
    }

    // 到馆预约（E10）的七个接口全部要登录：公开的只有 /api/v1/venues 下的四个读取接口和 /api/v1/experiences。
    @Test
    void venueBookingAndCheckinRoutesRequireALogin() throws Exception {
        String session = "/api/v1/venue-sessions/b5000000-0000-4000-8000-000000000001/participants";
        String booking = "/api/v1/venue-bookings/b6000000-0000-4000-8000-000000000001";

        for (var request : List.of(
                get(session),
                post("/api/v1/venue-bookings"),
                get("/api/v1/venue-bookings"),
                get(booking),
                post(booking + "/reschedule"),
                post(booking + "/cancel"),
                post("/api/v1/venue-checkins"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
    }

    // 线上体验记录的四个接口全部要登录；只有 GET /api/v1/experiences/{experienceId} 公开。
    @Test
    void experienceRecordRoutesRequireALogin() throws Exception {
        String record = "/api/v1/experience/records/b7000000-0000-4000-8000-000000000001";

        for (var request : List.of(
                get("/api/v1/experience/records"),
                get(record),
                post(record + "/end"),
                post("/api/v1/experience/trials"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
        mockMvc.perform(post("/api/v1/experiences/b1000000-0000-4000-8000-000000000003"))
                .andExpect(status().isUnauthorized());
    }

    // 四类专业服务（F2）的目录、详情和服务商主页公开只读：不带令牌也能读，写方法仍然要登录。
    @Test
    void proServiceReadsArePublic() throws Exception {
        com.lowaltitude.inspection.proservice.application.ProServiceReadService proServices =
                applicationContext.getBean(com.lowaltitude.inspection.proservice.application.ProServiceReadService.class);
        UUID service = UUID.fromString("f2100000-0000-4000-8000-000000000001");
        UUID provider = UUID.fromString("22222222-2222-2222-2222-222222222222");

        mockMvc.perform(get("/api/v1/pro-services?type=AERIAL&cityCode=370500")).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/pro-services/{id}?cityCode=370500", service)).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/providers/{id}?cityCode=370500", provider)).andExpect(status().isOk());
        org.mockito.Mockito.verify(proServices).list("AERIAL", "370500", null, null, null, null, 1, 20);
        org.mockito.Mockito.verify(proServices).detail(service, "370500");
        org.mockito.Mockito.verify(proServices).provider(provider, "370500");

        for (var request : List.of(
                post("/api/v1/pro-services"),
                put("/api/v1/pro-services/" + service),
                delete("/api/v1/providers/" + provider))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
        // 只放行这三个路径，旁边的路径仍然要登录。
        mockMvc.perform(get("/api/v1/providers/{id}/cases", provider))
                .andExpect(status().isUnauthorized());
    }

    // 发现页的图文内容（H1）公开只读：不带令牌也能读；写方法和旁边的路径仍然要登录。
    @Test
    void contentReadsArePublic() throws Exception {
        com.lowaltitude.inspection.content.application.ContentReadService content =
                applicationContext.getBean(com.lowaltitude.inspection.content.application.ContentReadService.class);
        UUID article = UUID.fromString("f3000000-0000-4000-8000-000000000001");

        mockMvc.perform(get("/api/v1/content/feed?cityCode=370500&channel=CASE")).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/content/feed?cityCode=370500&channel=VIDEO").param("keyword", "巡检"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/content/articles/{id}?cityCode=370500", article)).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/content/videos/{id}/author-videos?cityCode=370500&page=2&size=12", article))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(content).authorVideos(article, "370500", 2, 12);
        mockMvc.perform(get("/api/v1/content/articles/{id}/engagement?cityCode=370500", article))
                .andExpect(status().isOk());
        // R6-3 相关内容。
        mockMvc.perform(get("/api/v1/content/related?refType=PRODUCT&refId=c2000000-0000-4000-8000-000000000101"
                + "&cityCode=370500")).andExpect(status().isOk());
        org.mockito.Mockito.verify(content).feed("370500", "CASE", null, 1, 20, null);
        org.mockito.Mockito.verify(content).feed("370500", "VIDEO", "巡检", 1, 20, null);
        org.mockito.Mockito.verify(content).article(article, "370500");
        org.mockito.Mockito.verify(content).related("PRODUCT",
                UUID.fromString("c2000000-0000-4000-8000-000000000101"), "370500", null);

        for (var request : List.of(
                post("/api/v1/content/feed"),
                post("/api/v1/content/videos/" + article + "/author-videos"),
                post("/api/v1/content/related"),
                put("/api/v1/content/articles/" + article),
                put("/api/v1/content/articles/" + article + "/read"),
                put("/api/v1/content/articles/" + article + "/like"),
                delete("/api/v1/content/articles/" + article + "/like"),
                get("/api/v1/content/articles"),
                get("/api/v1/content/articles/" + article + "/refs"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
    }

    // 1.2.0 视频：详情、视频流、评论列表不带令牌也能读；点赞、关注、发评论、举报、隐藏要登录。
    @Test
    void videoReadsArePublicAndVideoWritesNeedALogin() throws Exception {
        com.lowaltitude.inspection.content.application.ContentVideoService videos =
                applicationContext.getBean(com.lowaltitude.inspection.content.application.ContentVideoService.class);
        UUID video = UUID.fromString("f3200000-0000-4000-8000-000000000001");
        UUID comment = UUID.fromString("f3300000-0000-4000-8000-000000000001");
        UUID organization = UUID.fromString("c1000000-0000-4000-8000-000000000001");

        mockMvc.perform(get("/api/v1/content/videos?cityCode=370500&startVideoId=" + video)).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/content/videos/{id}?cityCode=370500", video)).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/content/videos/{id}/comments", video)).andExpect(status().isOk());
        org.mockito.Mockito.verify(videos).stream("370500", null, video, null, null, null, null);
        org.mockito.Mockito.verify(videos).video(video, "370500", null);
        org.mockito.Mockito.verify(videos).comments(video, 1, 20, null);
        // 1.5.0 分享口令：取口令、用口令找视频都不用登录。
        mockMvc.perform(put("/api/v1/content/videos/{id}/share-code", video)).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/content/share-codes/{code}", "Rcqifk2P")).andExpect(status().isOk());
        org.mockito.Mockito.verify(videos).shareCode(video);
        org.mockito.Mockito.verify(videos).resolveShareCode("Rcqifk2P");

        for (var request : List.of(
                put("/api/v1/content/videos/" + video + "/like"),
                delete("/api/v1/content/videos/" + video + "/like"),
                post("/api/v1/content/videos/" + video + "/comments"),
                post("/api/v1/content/comments/" + comment + "/reports"),
                post("/api/v1/content/comments/" + comment + "/hide"),
                put("/api/v1/content/follows/" + organization),
                delete("/api/v1/content/follows/" + organization),
                get("/api/v1/content/videos/" + video + "/likes"),
                get("/api/v1/content/comments/" + comment),
                // 1.6.0 用户发布视频：上传、投稿、我的发布、删除都要登录。
                post("/api/v1/content/video-uploads"),
                get("/api/v1/content/video-uploads/" + comment),
                get("/api/v1/content/video-uploads/" + comment + "/preview.mp4"),
                post("/api/v1/content/video-uploads/" + comment + "/save"),
                delete("/api/v1/content/video-uploads/" + comment),
                post("/api/v1/content/video-submissions"),
                get("/api/v1/content/video-submissions/mine"),
                delete("/api/v1/content/video-submissions/" + comment),
                get("/api/v1/ops/content/video-submissions"),
                post("/api/v1/ops/content/video-submissions/" + comment + "/approve"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
    }

    // 询价商品（F4）的十个接口全部要登录；客户和商家各按令牌里的账号、机构，角色不对时 403。
    @Test
    void mallInquiryRoutesRequireALoginAndTheRightRole() throws Exception {
        String inquiry = "/api/v1/mall/inquiries/e4000000-0000-4000-8000-000000000001";
        String merchantInquiry = "/api/v1/provider/mall/inquiries/e4000000-0000-4000-8000-000000000001";
        for (var request : List.of(
                get("/api/v1/mall/inquiry-offers"), post("/api/v1/mall/inquiries"), get("/api/v1/mall/inquiries"),
                get(inquiry), post(inquiry + "/choice"), post(inquiry + "/close"),
                get("/api/v1/provider/mall/inquiries"), get(merchantInquiry), put(merchantInquiry + "/quote"),
                post(merchantInquiry + "/decline"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
        com.lowaltitude.inspection.mall.application.MallInquiryService inquiries = applicationContext.getBean(
                com.lowaltitude.inspection.mall.application.MallInquiryService.class);
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);

        mockMvc.perform(get("/api/v1/mall/inquiries").header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/provider/mall/inquiries").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(inquiries).list(SUBJECT_ID, null, 1, 20);
        org.mockito.Mockito.verify(inquiries).merchantInquiries(ORGANIZATION_ID, null, 1, 20);
        mockMvc.perform(get("/api/v1/provider/mall/inquiries").header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/mall/inquiries").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden());
        org.mockito.Mockito.verifyNoMoreInteractions(inquiries);
    }

    // 客服会话（G1）：全部要登录；客户接口要客户角色，/provider 要服务商操作员和机构，/platform/support 要平台客服角色。
    @Test
    void supportRoutesRequireALoginAndTheRightRole() throws Exception {
        String conversation = "/api/v1/conversations/e5000000-0000-4000-8000-000000000001";
        String provider = "/api/v1/provider/conversations/e5000000-0000-4000-8000-000000000001";
        String platform = "/api/v1/platform/support/conversations/e5000000-0000-4000-8000-000000000001";
        for (var request : List.of(
                get("/api/v1/conversations"), post("/api/v1/conversations"), get(conversation + "/messages"),
                post(conversation + "/messages"), post(conversation + "/read"), post("/api/v1/feedback"),
                get("/api/v1/provider/conversations"), get(provider + "/messages"), post(provider + "/messages"),
                post(provider + "/read"), get("/api/v1/platform/support/conversations"), get(platform + "/messages"),
                post(platform + "/messages"), post(platform + "/read"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
        com.lowaltitude.inspection.support.application.SupportService support = applicationContext.getBean(
                com.lowaltitude.inspection.support.application.SupportService.class);
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);
        Map<String, Object> supportClaims = validClaims(List.of(), 7);
        supportClaims.put("roles", List.of("PLATFORM_SUPPORT"));
        String supportToken = signedToken(supportClaims);
        Map<String, Object> platformOperatorClaims = validClaims(List.of(), 7);
        platformOperatorClaims.put("roles", List.of("PLATFORM_OPERATOR"));
        String platformOperatorToken = signedToken(platformOperatorClaims);

        mockMvc.perform(get("/api/v1/conversations").header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/provider/conversations").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/platform/support/conversations").header("Authorization", "Bearer " + supportToken))
                .andExpect(status().isOk());
        // 契约 1.1.0：平台运营也能读平台客服的会话（运营端“客服会话”菜单给这两个角色）。
        mockMvc.perform(get("/api/v1/platform/support/conversations")
                        .header("Authorization", "Bearer " + platformOperatorToken))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(support).conversations(SUBJECT_ID, 1, 20);
        org.mockito.Mockito.verify(support).deskConversations(
                com.lowaltitude.inspection.support.application.SupportDesk.organization(ORGANIZATION_ID), 1, 20);
        for (boolean supervisor : List.of(false, true)) {
            org.mockito.Mockito.verify(support).deskConversations(
                    com.lowaltitude.inspection.support.application.SupportDesk.platformSupport(SUBJECT_ID, supervisor), 1, 20,
                    com.lowaltitude.inspection.support.application.SupportDeskSort.LATEST,
                    com.lowaltitude.inspection.support.application.SupportDeskQueue.ALL, null,
                    com.lowaltitude.inspection.support.application.SupportDeskScope.MINE);
        }
        for (var refused : List.of(
                get("/api/v1/conversations").header("Authorization", "Bearer " + operatorToken),
                get("/api/v1/conversations").header("Authorization", "Bearer " + supportToken),
                get("/api/v1/provider/conversations").header("Authorization", "Bearer " + customerToken),
                get("/api/v1/provider/conversations").header("Authorization", "Bearer " + supportToken),
                get("/api/v1/platform/support/conversations").header("Authorization", "Bearer " + customerToken),
                get("/api/v1/platform/support/conversations").header("Authorization", "Bearer " + operatorToken))) {
            mockMvc.perform(refused).andExpect(status().isForbidden());
        }
        org.mockito.Mockito.verifyNoMoreInteractions(support);
    }

    // 收藏（计划 08 S5-6）：全部要登录和客户角色；账号只从令牌里取。
    @Test
    void favoriteRoutesRequireALoginAndTheCustomerRole() throws Exception {
        String target = "/api/v1/favorites/PRODUCT/a1000000-0000-4000-8000-000000000001";
        for (var request : List.of(get("/api/v1/favorites?group=GOODS&cityCode=370500"), get(target),
                put(target + "?cityCode=370500"), delete(target))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
        com.lowaltitude.inspection.favorite.application.FavoriteService favorites = applicationContext.getBean(
                com.lowaltitude.inspection.favorite.application.FavoriteService.class);
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);

        mockMvc.perform(get("/api/v1/favorites?group=GOODS&cityCode=370500")
                        .header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(favorites).list(SUBJECT_ID, "GOODS", "370500", 1, 10);
        mockMvc.perform(delete(target).header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        org.mockito.Mockito.verifyNoMoreInteractions(favorites);
    }

    // 运营端（S3-1）：/api/v1/ops/** 全部要登录；城市开通、机构入驻只给平台运营，举报与反馈只给平台客服；
    // 客户、服务商操作员、直播主办一律 403，服务不被调用。
    @Test
    void opsRoutesNeedThePlatformRoleOfEachDesk() throws Exception {
        UUID organization = UUID.fromString("c1000000-0000-4000-8000-000000000001");
        mockMvc.perform(get("/api/v1/ops/dashboard/pending"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        for (var request : opsOperatorRoutes(organization)) {
            mockMvc.perform(request).andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
        for (var request : opsSupportRoutes()) {
            mockMvc.perform(request).andExpect(status().isUnauthorized());
        }

        var cities = applicationContext.getBean(
                com.lowaltitude.inspection.application.city.CityOperationsService.class);
        var organizations = applicationContext.getBean(
                com.lowaltitude.inspection.identity.application.OrganizationOnboardingService.class);
        var support = applicationContext.getBean(
                com.lowaltitude.inspection.support.application.SupportService.class);
        var activityOps = applicationContext.getBean(
                com.lowaltitude.inspection.activity.application.ops.ActivityOpsService.class);
        org.mockito.Mockito.clearInvocations(cities, organizations, support, activityOps);
        var contentOps = applicationContext.getBean(
                com.lowaltitude.inspection.content.application.ops.ContentOpsService.class);
        org.mockito.Mockito.clearInvocations(cities, organizations, support, contentOps);
        String operatorToken = tokenWithRoles(List.of("PLATFORM_OPERATOR"));
        String supportToken = tokenWithRoles(List.of("PLATFORM_SUPPORT"));

        mockMvc.perform(get("/api/v1/ops/cities").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/ops/organizations").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/ops/feedback").header("Authorization", "Bearer " + supportToken))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(cities).cities(null, null, null, 1, 20);
        org.mockito.Mockito.verify(organizations).organizations(null, null, null, 1, 20);
        org.mockito.Mockito.verify(support).opsFeedback(null, null, 1, 20);
        mockMvc.perform(get("/api/v1/ops/content/articles").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(contentOps).articles(null, null, null, null, 1, 20);

        for (String token : List.of(signedToken(List.of(), 7), tokenWithRoles(List.of("PROVIDER_OPERATOR")),
                tokenWithRoles(List.of("LIVE_HOST")), tokenWithRoles(List.of("PROVIDER_OPERATOR", "LIVE_HOST")))) {
            for (var request : opsOperatorRoutes(organization)) {
                mockMvc.perform(request.header("Authorization", "Bearer " + token))
                        .andExpect(status().isForbidden())
                        .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
            }
            for (var request : opsSupportRoutes()) {
                mockMvc.perform(request.header("Authorization", "Bearer " + token)).andExpect(status().isForbidden());
            }
        }
        // 平台客服不是平台运营，平台运营也不处理反馈。
        for (var request : List.of(get("/api/v1/ops/cities"), get("/api/v1/ops/organizations"),
                get("/api/v1/ops/organizations/" + organization), get("/api/v1/ops/catalog/products"),
                get("/api/v1/ops/merchant-accounts"), get("/api/v1/ops/imports/kinds"),
                get("/api/v1/ops/imports/batches"),
                get("/api/v1/ops/activities"),
                get("/api/v1/ops/content/articles"),
                get("/api/v1/ops/content/videos"))) {
            mockMvc.perform(request.header("Authorization", "Bearer " + supportToken))
                    .andExpect(status().isForbidden());
        }
        mockMvc.perform(get("/api/v1/ops/feedback").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden());
        org.mockito.Mockito.verifyNoMoreInteractions(cities, organizations, support,
                applicationContext.getBean(com.lowaltitude.inspection.mall.application.MallCatalogOpsService.class),
                applicationContext.getBean(
                        com.lowaltitude.inspection.trade.application.OpsMerchantAccountService.class),
                applicationContext.getBean(com.lowaltitude.inspection.opsimport.application.OpsImportService.class));
        org.mockito.Mockito.verifyNoMoreInteractions(cities, organizations, support, activityOps);
        org.mockito.Mockito.verifyNoMoreInteractions(cities, organizations, support, contentOps);
    }

    /** 每次新建，请求头不会在几轮之间叠加。 */
    private static List<org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder> opsOperatorRoutes(
            UUID organization) {
        UUID attachment = UUID.fromString("e7000000-0000-4000-8000-000000000002");
        String orgPath = "/api/v1/ops/organizations/" + organization;
        String venuePath = "/api/v1/ops/venues/b2000000-0000-4000-8000-000000000001";
        return List.of(
                get("/api/v1/ops/cities"), put("/api/v1/ops/cities/370500/service-status"),
                get("/api/v1/ops/organizations"), post("/api/v1/ops/organizations"), get(orgPath),
                put(orgPath + "/qualification"), post(orgPath + "/qualification/review"),
                post(orgPath + "/attachments"), get(orgPath + "/attachments/" + attachment + "/content"),
                delete(orgPath + "/attachments/" + attachment), post(orgPath + "/accounts"),
                put(orgPath + "/accounts/" + SUBJECT_ID + "/roles"),
                // S3-1 第二部分：商品与供给、收款账户、批量导入
                get("/api/v1/ops/catalog/products"), post("/api/v1/ops/catalog/products"),
                get("/api/v1/ops/catalog/products/" + attachment), put("/api/v1/ops/catalog/products/" + attachment),
                post("/api/v1/ops/catalog/products/" + attachment + "/status"),
                post("/api/v1/ops/catalog/products/" + attachment + "/skus"),
                put("/api/v1/ops/catalog/products/" + attachment + "/skus/" + attachment),
                post("/api/v1/ops/catalog/products/" + attachment + "/offers"),
                put("/api/v1/ops/catalog/products/" + attachment + "/offers/" + attachment),
                post("/api/v1/ops/catalog/products/" + attachment + "/offers/" + attachment + "/status"),
                post("/api/v1/ops/catalog/media"),
                get("/api/v1/ops/merchant-accounts"), put("/api/v1/ops/merchant-accounts/" + organization),
                get("/api/v1/ops/imports/kinds"), post("/api/v1/ops/imports/MALL/checks"),
                get("/api/v1/ops/imports/batches"), get("/api/v1/ops/imports/batches/" + attachment),
                post("/api/v1/ops/imports/batches/" + attachment + "/run"),
                // S3-1 第三部分：素材上传与预览
                post("/api/v1/ops/media"), get("/api/v1/ops/media/" + attachment + ".png"),
                // S3-1 第三部分：活动与场次
                get("/api/v1/ops/activities"), post("/api/v1/ops/activities"),
                get("/api/v1/ops/activities/" + attachment), put("/api/v1/ops/activities/" + attachment),
                delete("/api/v1/ops/activities/" + attachment + "?version=0"),
                post("/api/v1/ops/activities/" + attachment + "/publish"),
                post("/api/v1/ops/activities/" + attachment + "/offline"),
                post("/api/v1/ops/activities/" + attachment + "/sessions"),
                put("/api/v1/ops/activities/" + attachment + "/sessions/" + attachment),
                delete("/api/v1/ops/activities/" + attachment + "/sessions/" + attachment + "?version=0"),
                post("/api/v1/ops/activities/" + attachment + "/sessions/" + attachment + "/stop-sale"),
                post("/api/v1/ops/activities/" + attachment + "/sessions/" + attachment + "/resume-sale"),
                // S3-1 第三部分：场馆与设备
                get("/api/v1/ops/venues"), post("/api/v1/ops/venues"), get(venuePath), put(venuePath),
                post(venuePath + "/publish"), post(venuePath + "/offline"),
                post(venuePath + "/projects"), put(venuePath + "/projects/" + attachment),
                put(venuePath + "/projects/" + attachment + "/status"),
                get(venuePath + "/projects/" + attachment + "/sessions"),
                post(venuePath + "/projects/" + attachment + "/sessions/generate"),
                post(venuePath + "/sessions/" + attachment + "/stop-sale"),
                post(venuePath + "/sessions/" + attachment + "/resume-sale"),
                post(venuePath + "/sessions/" + attachment + "/cancel"),
                post(venuePath + "/devices"), put(venuePath + "/devices/" + attachment),
                put(venuePath + "/devices/" + attachment + "/status"),
                // S3-1 第三部分：发现内容（图文、视频）
                get("/api/v1/ops/content/articles"), post("/api/v1/ops/content/articles"),
                get("/api/v1/ops/content/articles/" + attachment), put("/api/v1/ops/content/articles/" + attachment),
                post("/api/v1/ops/content/articles/" + attachment + "/publish"),
                post("/api/v1/ops/content/articles/" + attachment + "/offline"),
                get("/api/v1/ops/content/videos"), post("/api/v1/ops/content/videos"),
                get("/api/v1/ops/content/videos/" + attachment), put("/api/v1/ops/content/videos/" + attachment),
                post("/api/v1/ops/content/videos/" + attachment + "/publish"),
                post("/api/v1/ops/content/videos/" + attachment + "/offline"),
                // S3-1 第三部分：巡检和专业服务目录
                get("/api/v1/ops/inspection/categories"), post("/api/v1/ops/inspection/categories"),
                put("/api/v1/ops/inspection/categories/POWER"), put("/api/v1/ops/inspection/categories/POWER/status"),
                get("/api/v1/ops/inspection/services"), post("/api/v1/ops/inspection/services"),
                get("/api/v1/ops/inspection/services/" + attachment),
                put("/api/v1/ops/inspection/services/" + attachment),
                post("/api/v1/ops/inspection/services/" + attachment + "/publish"),
                post("/api/v1/ops/inspection/services/" + attachment + "/offline"),
                get("/api/v1/ops/pro-services"), post("/api/v1/ops/pro-services"),
                get("/api/v1/ops/pro-services/" + attachment), put("/api/v1/ops/pro-services/" + attachment),
                post("/api/v1/ops/pro-services/" + attachment + "/publish"),
                post("/api/v1/ops/pro-services/" + attachment + "/offline"));
    }

    private static List<org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder> opsSupportRoutes() {
        return List.of(get("/api/v1/ops/feedback"),
                post("/api/v1/ops/feedback/e7000000-0000-4000-8000-000000000001/handle"));
    }

    // 课程（S5-5）：列表、线上课详情、试听不登录也能看；“我和这门课”、购买、我的课程、学习、退款都要登录和客户角色；
    // 运营端课程只给平台运营。
    @Test
    void courseReadsArePublicAndEverythingElseNeedsACustomer() throws Exception {
        com.lowaltitude.inspection.course.application.CourseService courses = applicationContext.getBean(
                com.lowaltitude.inspection.course.application.CourseService.class);
        UUID courseId = UUID.fromString("d7c00000-0000-4000-8000-000000000001");
        UUID enrollmentId = UUID.fromString("d7c90000-0000-4000-8000-000000000001");
        UUID lessonId = UUID.fromString("d7c20000-0000-4000-8000-000000000101");
        String enrollment = "/api/v1/course-enrollments/" + enrollmentId;

        mockMvc.perform(get("/api/v1/courses?cityCode=370500")).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/courses/" + courseId)).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/course-trials?courseId=" + courseId)).andExpect(status().isOk());
        org.mockito.Mockito.verify(courses).list("370500", null, null, null, 1, 20);
        org.mockito.Mockito.verify(courses).detail(courseId);
        org.mockito.Mockito.verify(courses).trial(courseId, null);

        for (var request : List.of(
                get("/api/v1/courses/" + courseId + "/me"), post("/api/v1/course-enrollments"),
                get("/api/v1/course-enrollments"), get(enrollment),
                post(enrollment + "/lessons/" + lessonId + "/playback"),
                post(enrollment + "/lessons/" + lessonId + "/completion"), post(enrollment + "/refund"),
                post("/api/v1/courses"), get("/api/v1/ops/courses"), get("/api/v1/ops/courses/" + courseId))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }

        String customerToken = signedToken(List.of(), 7);
        mockMvc.perform(get("/api/v1/courses/" + courseId + "/me").header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(courses).mine(SUBJECT_ID, courseId);
        mockMvc.perform(get(enrollment).header("Authorization", "Bearer " + customerToken)).andExpect(status().isOk());
        org.mockito.Mockito.verify(courses).enrollment(SUBJECT_ID, enrollmentId);
        mockMvc.perform(get("/api/v1/ops/courses").header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isForbidden());

        Map<String, Object> merchantClaims = validClaims(List.of(), 7);
        merchantClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        mockMvc.perform(get(enrollment).header("Authorization", "Bearer " + signedToken(merchantClaims)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
    }

    private String tokenWithRoles(List<String> roles) throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.put("roles", roles);
        return signedToken(claims);
    }

    // 直播（M20）已于 2026-12-15 删除：原来公开的列表、详情、弹幕、观看和服务商回调不再放行，不登录一律 401。
    @Test
    void removedLiveRoutesAreNoLongerPublic() throws Exception {
        String room = "/api/v1/live/rooms/f4000000-0000-4000-8000-000000000001";
        for (var request : List.of(get("/api/v1/live/rooms?cityCode=370500"), get(room + "?cityCode=370500"),
                get(room + "/comments?since=3"), post(room + "/views"), post("/api/v1/live/stream-callbacks"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
    }

    // 设备租赁（F3）的十八个接口全部要登录，没有公开的。
    @Test
    void rentalRoutesRequireALogin() throws Exception {
        String inquiry = "/api/v1/rental-inquiries/e1000000-0000-4000-8000-000000000001";
        String order = "/api/v1/rental-orders/e2000000-0000-4000-8000-000000000001";
        String merchantInquiry = "/api/v1/provider/rental-inquiries/e1000000-0000-4000-8000-000000000001";
        String merchantOrder = "/api/v1/provider/rental-orders/e2000000-0000-4000-8000-000000000001";

        for (var request : List.of(
                post("/api/v1/rental-inquiries"), get("/api/v1/rental-inquiries"), get(inquiry),
                post(inquiry + "/close"), post(inquiry + "/confirm"), get("/api/v1/rental-orders"), get(order),
                post(order + "/handover-confirmation"), post(order + "/return-confirmation"),
                get("/api/v1/provider/rental-inquiries"), get(merchantInquiry), put(merchantInquiry + "/quote"),
                post(merchantInquiry + "/decline"), get("/api/v1/provider/rental-orders"), get(merchantOrder),
                post(merchantOrder + "/handover"), post(merchantOrder + "/return"), post(merchantOrder + "/cancel"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
    }

    // 客户按令牌里的账号读自己的租赁订单；出租方按令牌里的机构读；角色不对时 403，服务不被调用。
    @Test
    void rentalRoutesUseTheSubjectRolesAndOrganizationOfTheToken() throws Exception {
        com.lowaltitude.inspection.rental.application.RentalService rentals = applicationContext.getBean(
                com.lowaltitude.inspection.rental.application.RentalService.class);
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);

        mockMvc.perform(get("/api/v1/rental-orders").header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/provider/rental-orders").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(rentals).listOrders(SUBJECT_ID, null, 1, 20);
        org.mockito.Mockito.verify(rentals).merchantOrders(ORGANIZATION_ID, null, 1, 20);

        mockMvc.perform(get("/api/v1/provider/rental-orders").header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/rental-orders").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden());
        org.mockito.Mockito.verifyNoMoreInteractions(rentals);
    }

    // 需求与报价（F1）的十四个接口全部要登录，没有公开的。
    @Test
    void demandRoutesRequireALogin() throws Exception {
        String demand = "/api/v1/demands/d1000000-0000-4000-8000-000000000001";
        String providerDemand = "/api/v1/provider/demands/d1000000-0000-4000-8000-000000000001";

        for (var request : List.of(
                post("/api/v1/demands"),
                get("/api/v1/demands"),
                get(demand),
                put(demand),
                delete(demand),
                post(demand + "/submit"),
                post(demand + "/cancel"),
                get(demand + "/quotes"),
                post(demand + "/choice"),
                get("/api/v1/demand-providers"),
                get("/api/v1/provider/demands"),
                get(providerDemand),
                put(providerDemand + "/quote"),
                delete(providerDemand + "/quote"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
    }

    // 客户的需求按令牌里的账号读；服务商按令牌里的机构读；角色不对时 403，服务不被调用。
    @Test
    void demandRoutesUseTheSubjectRolesAndOrganizationOfTheToken() throws Exception {
        com.lowaltitude.inspection.demand.application.DemandService demands = applicationContext.getBean(
                com.lowaltitude.inspection.demand.application.DemandService.class);
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);

        mockMvc.perform(get("/api/v1/demands").header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/provider/demands").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/demand-providers?cityCode=370500")
                        .header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isOk());

        org.mockito.Mockito.verify(demands).list(SUBJECT_ID, null, null, 1, 20);
        org.mockito.Mockito.verify(demands).listForProvider(ORGANIZATION_ID, null, 1, 20);
        org.mockito.Mockito.verify(demands).invitableProviders("370500", null);

        mockMvc.perform(get("/api/v1/provider/demands").header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        mockMvc.perform(get("/api/v1/demands").header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        org.mockito.Mockito.verifyNoMoreInteractions(demands);
    }

    // 登录后账号、角色、机构都取自令牌：客户读自己的参与人，服务商操作员按本机构核销，互相不能越界。
    @Test
    void venueBookingUsesTheSubjectRolesAndOrganizationOfTheToken() throws Exception {
        com.lowaltitude.inspection.experience.application.VenueBookingService bookings = applicationContext.getBean(
                com.lowaltitude.inspection.experience.application.VenueBookingService.class);
        UUID session = UUID.fromString("b5000000-0000-4000-8000-000000000001");
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);
        String checkin = "{\"code\":\"VEN-7K2M-9QXD-4HTP\"}";

        mockMvc.perform(get("/api/v1/venue-sessions/{id}/participants", session)
                        .header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/venue-checkins")
                        .header("Authorization", "Bearer " + operatorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(checkin))
                .andExpect(status().isOk());

        org.mockito.Mockito.verify(bookings).listParticipants(SUBJECT_ID, "测试客户", session);
        org.mockito.Mockito.verify(bookings).checkIn(SUBJECT_ID, ORGANIZATION_ID, "VEN-7K2M-9QXD-4HTP");

        mockMvc.perform(post("/api/v1/venue-checkins")
                        .header("Authorization", "Bearer " + customerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(checkin))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        mockMvc.perform(get("/api/v1/venue-sessions/{id}/participants", session)
                        .header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        org.mockito.Mockito.verifyNoMoreInteractions(bookings);
    }

    @Test
    void anonymousExperienceAndVenueReadsArePublicButOtherMethodsRequireAuthentication() throws Exception {
        String venue = "/api/v1/venues/b2000000-0000-4000-8000-000000000001";
        mockMvc.perform(get("/api/v1/experiences")).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/experiences/b1000000-0000-4000-8000-000000000003")).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/venues").param("cityCode", "370500")).andExpect(status().isOk());
        mockMvc.perform(get(venue).param("cityCode", "370500")).andExpect(status().isOk());
        mockMvc.perform(get(venue + "/sessions")
                        .param("cityCode", "370500")
                        .param("projectId", "b4000000-0000-4000-8000-000000000101")
                        .param("date", "2026-11-17"))
                .andExpect(status().isOk());
        mockMvc.perform(get(venue + "/devices").param("cityCode", "370500")).andExpect(status().isOk());
        // R6-2 先体验：商品能在哪体验也公开；写方法仍然要登录。
        mockMvc.perform(get("/api/v1/experience/product-experiences")
                        .param("productId", "c2000000-0000-4000-8000-000000000101")
                        .param("cityCode", "370500"))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/experience/product-experiences"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));

        mockMvc.perform(post("/api/v1/venues"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        // 到馆预约还不存在；白名单之外的路径一律要登录。
        mockMvc.perform(get(venue + "/bookings"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    // 站内信全部要登录；登录后收件人只来自令牌。
    @Test
    void notificationsRequireALoginOnEveryRoute() throws Exception {
        mockMvc.perform(get("/api/v1/notifications"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        mockMvc.perform(get("/api/v1/notifications/unread-count"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/notifications/read-all"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/notifications/70000000-0000-4000-8000-000000000001/read"))
                .andExpect(status().isUnauthorized());

        org.mockito.Mockito.when(applicationContext.getBean(NotificationService.class).unreadCount(SUBJECT_ID, false, null))
                .thenReturn(null);
        mockMvc.perform(get("/api/v1/notifications/unread-count")
                        .header("Authorization", "Bearer " + signedToken(List.of(), 7)))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(applicationContext.getBean(NotificationService.class)).unreadCount(SUBJECT_ID, false, null);
    }

    // S5-9：通知开关和设备推送标识要登录；公告详情和“协议有更新”公开；发布公告要平台运营。
    @Test
    void systemNoticeReadsArePublicAndEverythingElseNeedsALoginAndTheRightRole() throws Exception {
        mockMvc.perform(get("/api/v1/notifications/preferences")).andExpect(status().isUnauthorized());
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/v1/notifications/preferences").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"activityPush\":false}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/v1/notifications/push-devices").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"platform\":\"ANDROID\",\"pushClientId\":\"cid\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/ops/notifications/system-notices").header("Idempotency-Key", "k")
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());

        var notices = applicationContext.getBean(
                com.lowaltitude.inspection.notification.application.SystemNoticeService.class);
        org.mockito.Mockito.when(notices.latestAbout("PRIVACY_POLICY")).thenReturn(java.util.Optional.empty());
        mockMvc.perform(get("/api/v1/system-notices/agreement-updates").param("agreement", "PRIVACY_POLICY"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/system-notices/c5000000-0000-4000-8000-000000000001"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/ops/notifications/system-notices")
                        .header("Authorization", "Bearer " + signedToken(List.of("CUSTOMER"), 7)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        org.mockito.Mockito.verify(notices, org.mockito.Mockito.never()).list(
                org.mockito.ArgumentMatchers.anyInt(), org.mockito.ArgumentMatchers.anyInt());
    }

    @Test
    void anonymousHomeRecommendIsPublicAndReadOnly() throws Exception {
        mockMvc.perform(get("/api/v1/home/recommend").param("cityCode", "370500"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.activities").isArray());
        mockMvc.perform(post("/api/v1/home/recommend"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        mockMvc.perform(get("/api/v1/home/other"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    @Test
    void anonymousSearchIsPublicAndReadOnly() throws Exception {
        mockMvc.perform(get("/api/v1/search").param("cityCode", "370500").param("keyword", "测绘"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.scope").value("ALL"))
                .andExpect(jsonPath("$.products.items").isArray());
        mockMvc.perform(post("/api/v1/search"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        mockMvc.perform(get("/api/v1/search/other"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    @Test
    void anonymousMallReadsArePublicButCartAndOrderPathsRequireAuthentication() throws Exception {
        String product = "/api/v1/mall/products/c2000000-0000-4000-8000-000000000101";
        mockMvc.perform(get("/api/v1/mall/products").param("cityCode", "370500")).andExpect(status().isOk());
        mockMvc.perform(get(product).param("cityCode", "370500")).andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/mall/products"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        // 购物车要登录；订单还不存在，白名单之外的路径一律要登录。
        mockMvc.perform(get("/api/v1/mall/cart"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        mockMvc.perform(get(product + "/offers"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    @Test
    void anonymousImageSearchDoesNotOpenOtherMallPostsOrSubpaths() throws Exception {
        String path = "/api/v1/mall/image-search";
        mockMvc.perform(multipart(path).file("file", new byte[]{1}).param("cityCode", "370500"))
                .andExpect(status().isOk());
        mockMvc.perform(get(path)).andExpect(status().isUnauthorized());
        mockMvc.perform(post(path + "/extra")).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/mall/recommendations")).andExpect(status().isUnauthorized());
    }

    // 收货地址、购物车、结算预览全部要登录。
    @Test
    void addressCartAndCheckoutRoutesRequireALogin() throws Exception {
        String address = "/api/v1/account/addresses/d1000000-0000-4000-8000-000000000001";
        String cartItem = "/api/v1/mall/cart/items/c5000000-0000-4000-8000-000000000001";

        for (var request : List.of(
                get("/api/v1/account/addresses"),
                post("/api/v1/account/addresses"),
                put(address),
                delete(address),
                get("/api/v1/mall/cart").param("cityCode", "370500"),
                get("/api/v1/mall/cart/count").param("cityCode", "370500"),
                post("/api/v1/mall/cart/items"),
                put(cartItem),
                post("/api/v1/mall/cart/remove"),
                post("/api/v1/mall/cart/remove-invalid"),
                get("/api/v1/mall/checkout-preview").param("cityCode", "370500"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
        // 过期的令牌版本和没带令牌一样。
        mockMvc.perform(get("/api/v1/mall/cart/count")
                        .param("cityCode", "370500")
                        .header("Authorization", "Bearer " + signedToken(List.of(), 6)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    // 交易的买家接口、商家接口和平台登记接口都不在白名单里：没带令牌或令牌版本过期都是 401，服务一次都不调。
    @Test
    void tradeRoutesRequireALogin() throws Exception {
        TradeOrderService orders = applicationContext.getBean(TradeOrderService.class);
        TradePaymentService payments = applicationContext.getBean(TradePaymentService.class);
        TradeRefundService refunds = applicationContext.getBean(TradeRefundService.class);
        TradeReconciliationService reconciliation = applicationContext.getBean(TradeReconciliationService.class);
        TradeChannelCheckService channelCheck = applicationContext.getBean(TradeChannelCheckService.class);
        org.mockito.Mockito.clearInvocations(orders, payments, refunds, reconciliation, channelCheck);
        String order = "/api/v1/trade/orders/e1000000-0000-4000-8000-000000000001";
        String merchantOrder = "/api/v1/provider/trade/orders/e1000000-0000-4000-8000-000000000001";

        for (var request : List.of(
                post("/api/v1/trade/orders"),
                get("/api/v1/trade/orders"),
                get(order),
                post(order + "/cancel"),
                post(order + "/payments")
                        .header("Idempotency-Key", "a0000000-0000-4000-8000-000000000001")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"channel\":\"WECHAT_APP\"}"),
                post(order + "/payment-check"),
                post(order + "/receipt"),
                get("/api/v1/provider/trade/orders"),
                post(merchantOrder + "/shipment"),
                post(merchantOrder + "/pickup"),
                post(merchantOrder + "/refunds"),
                // 回调地址只放行 POST。
                get("/api/v1/trade/channels/wechat/notifications"),
                put("/api/v1/platform/trade/merchant-accounts/" + ORGANIZATION_ID),
                // E06 的对账：读结果（JSON、CSV）和立刻跑一次。
                get("/api/v1/platform/trade/reconciliation").param("date", "2026-11-17"),
                get("/api/v1/platform/trade/reconciliation").param("date", "2026-11-17").param("format", "CSV"),
                post("/api/v1/platform/trade/reconciliation/runs").param("date", "2026-11-17"),
                // S2-1 支付通道自检。
                post("/api/v1/platform/trade/channel-checks").param("subMchid", "1900000109"))) {
            mockMvc.perform(request)
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
        }
        mockMvc.perform(get("/api/v1/trade/orders")
                        .header("Authorization", "Bearer " + signedToken(List.of(), 6)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));

        org.mockito.Mockito.verifyNoInteractions(orders, payments, refunds, reconciliation, channelCheck);
    }

    // 对账（E06）只给平台运营：客户、商家操作员都是 403，服务一次都不调；平台运营的令牌读得到 JSON 和 CSV、能跑对账。
    @Test
    void reconciliationNeedsAPlatformOperator() throws Exception {
        TradeReconciliationService reconciliation = applicationContext.getBean(TradeReconciliationService.class);
        org.mockito.Mockito.reset(reconciliation);
        java.time.LocalDate day = java.time.LocalDate.parse("2026-11-17");
        Map<String, Object> merchantClaims = validClaims(List.of(), 7);
        merchantClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        Map<String, Object> platformClaims = validClaims(List.of(), 7);
        platformClaims.put("roles", List.of("PLATFORM_OPERATOR"));

        for (String token : List.of(signedToken(List.of(), 7), signedToken(merchantClaims))) {
            mockMvc.perform(get("/api/v1/platform/trade/reconciliation")
                            .param("date", "2026-11-17")
                            .header("Authorization", "Bearer " + token))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
            mockMvc.perform(post("/api/v1/platform/trade/reconciliation/runs")
                            .param("date", "2026-11-17")
                            .header("Authorization", "Bearer " + token))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        }
        org.mockito.Mockito.verifyNoInteractions(reconciliation);

        String platformToken = signedToken(platformClaims);
        org.mockito.Mockito.when(reconciliation.read(day)).thenReturn(
                new com.lowaltitude.inspection.trade.application.TradeViews.ReconciliationView(
                        day, Instant.parse("2026-11-18T02:05:00Z"), 3, List.of(
                        new com.lowaltitude.inspection.trade.application.TradeViews.ReconciliationDifferenceView(
                                "AMOUNT_MISMATCH", "1900000101", "P0000000001", null, 100L, 99L))));
        org.mockito.Mockito.when(reconciliation.reconcile(day, true)).thenReturn(
                new com.lowaltitude.inspection.trade.application.TradeViews.ReconciliationRunView(day, 2, 2, 0, 0, 1));

        mockMvc.perform(get("/api/v1/platform/trade/reconciliation")
                        .param("date", "2026-11-17")
                        .header("Authorization", "Bearer " + platformToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.date").value("2026-11-17"))
                .andExpect(jsonPath("$.importedAt").value("2026-11-18T02:05:00Z"))
                .andExpect(jsonPath("$.matchedCount").value(3))
                .andExpect(jsonPath("$.differences[0].kind").value("AMOUNT_MISMATCH"))
                .andExpect(jsonPath("$.differences[0].outRefundNo").value(org.hamcrest.Matchers.nullValue()));
        String csv = mockMvc.perform(get("/api/v1/platform/trade/reconciliation")
                        .param("date", "2026-11-17")
                        .param("format", "CSV")
                        .header("Authorization", "Bearer " + platformToken))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Disposition", "attachment; filename=\"reconciliation-2026-11-17.csv\""))
                .andReturn()
                .getResponse()
                .getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        org.assertj.core.api.Assertions.assertThat(csv).startsWith("\uFEFF日期,").contains("P0000000001,,1.00,0.99");
        mockMvc.perform(post("/api/v1/platform/trade/reconciliation/runs")
                        .param("date", "2026-11-17")
                        .param("redo", "true")
                        .header("Authorization", "Bearer " + platformToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.merchants").value(2))
                .andExpect(jsonPath("$.differences").value(1));

        org.mockito.Mockito.verify(reconciliation, org.mockito.Mockito.times(2)).read(day);
        org.mockito.Mockito.verify(reconciliation).reconcile(day, true);
        org.mockito.Mockito.verifyNoMoreInteractions(reconciliation);
    }

    // 商家接口（E05）：要 PROVIDER_OPERATOR 角色和令牌里的机构；机构、操作员只取自令牌，请求里写别的没有用。
    // 客户是 403；令牌里没有机构的在验签时就被拒（401）。两种都不调服务。
    @Test
    void merchantRoutesNeedAProviderOperatorOfTheTokensOrganization() throws Exception {
        TradeOrderService orders = applicationContext.getBean(TradeOrderService.class);
        TradeRefundService refunds = applicationContext.getBean(TradeRefundService.class);
        org.mockito.Mockito.reset(orders, refunds);
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);
        Map<String, Object> homelessClaims = validClaims(List.of(), 7);
        homelessClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        homelessClaims.remove("organizationId");
        String homelessToken = signedToken(homelessClaims);
        UUID orderId = UUID.fromString("e1000000-0000-4000-8000-000000000001");
        UUID key = UUID.fromString("a0000000-0000-4000-8000-000000000001");
        String order = "/api/v1/provider/trade/orders/" + orderId;
        String otherOrganization = "33333333-3333-3333-3333-333333333333";

        for (String token : List.of(customerToken, homelessToken)) {
            int expected = token.equals(customerToken) ? 403 : 401;
            String code = token.equals(customerToken) ? "COMMON_FORBIDDEN" : "COMMON_UNAUTHORIZED";
            for (var request : List.of(
                    get("/api/v1/provider/trade/orders"),
                    get(order),
                    get("/api/v1/provider/trade/merchant-account"),
                    post(order + "/shipment")
                            .header("Idempotency-Key", key.toString())
                            .header("If-Match", "\"0\"")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"carrierName\":\"顺丰速运\",\"trackingNo\":\"SF1\"}"),
                    post(order + "/pickup")
                            .header("Idempotency-Key", key.toString())
                            .header("If-Match", "\"0\"")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"pickupCode\":\"123456\"}"),
                    post(order + "/refunds")
                            .header("Idempotency-Key", key.toString())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"amountMinor\":1000,\"reason\":\"少发一件\"}"))) {
                mockMvc.perform(request.header("Authorization", "Bearer " + token))
                        .andExpect(status().is(expected))
                        .andExpect(jsonPath("$.code").value(code));
            }
        }
        org.mockito.Mockito.verifyNoInteractions(orders, refunds);

        org.mockito.Mockito.when(orders.completePickup(ORGANIZATION_ID, SUBJECT_ID, orderId, 0, "123456"))
                .thenReturn(new com.lowaltitude.inspection.trade.application.TradeViews.TradeOrderView(
                        orderId, "MO2026111900000001", "MALL", null,
                        com.lowaltitude.inspection.trade.application.TradeOrderStatus.COMPLETED, null, List.of(), null,
                        null, null, null, null, null, null, null, null, List.of(), false, 1));
        mockMvc.perform(get("/api/v1/provider/trade/orders")
                        .param("organizationId", otherOrganization)
                        .header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isOk());
        mockMvc.perform(post(order + "/pickup")
                        .header("Authorization", "Bearer " + operatorToken)
                        .header("Idempotency-Key", key.toString())
                        .header("If-Match", "\"0\"")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pickupCode\":\"123456\",\"organizationId\":\"" + otherOrganization + "\"}"))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", "\"1\""));
        mockMvc.perform(post(order + "/refunds")
                        .header("Authorization", "Bearer " + operatorToken)
                        .header("Idempotency-Key", key.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"amountMinor\":1000,\"reason\":\"少发一件\"}"))
                .andExpect(status().isCreated());

        org.mockito.Mockito.verify(orders).listForMerchant(ORGANIZATION_ID, null, null, 1, 20);
        org.mockito.Mockito.verify(orders).completePickup(ORGANIZATION_ID, SUBJECT_ID, orderId, 0, "123456");
        org.mockito.Mockito.verify(refunds).merchantRefund(ORGANIZATION_ID, SUBJECT_ID, orderId, key, 1000L, "少发一件");
        org.mockito.Mockito.verifyNoMoreInteractions(orders, refunds);
        org.mockito.Mockito.reset(orders, refunds);
    }

    // 确认收货（E05）是买家接口：要客户角色，买家只取自令牌；商家操作员是 403。
    @Test
    void receivingNeedsACustomerAndUsesTheSubjectOfTheToken() throws Exception {
        TradeOrderService orders = applicationContext.getBean(TradeOrderService.class);
        org.mockito.Mockito.reset(orders);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        UUID orderId = UUID.fromString("e1000000-0000-4000-8000-000000000001");
        String receipt = "/api/v1/trade/orders/" + orderId + "/receipt";

        mockMvc.perform(post(receipt)
                        .header("Authorization", "Bearer " + signedToken(operatorClaims))
                        .header("Idempotency-Key", "a0000000-0000-4000-8000-000000000001")
                        .header("If-Match", "\"2\""))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        org.mockito.Mockito.verifyNoInteractions(orders);

        org.mockito.Mockito.when(orders.confirmReceipt(SUBJECT_ID, orderId, 2))
                .thenThrow(new com.lowaltitude.inspection.trade.application.TradeException(
                        com.lowaltitude.inspection.trade.application.TradeException.Error.ORDER_STATE_INVALID));
        mockMvc.perform(post(receipt)
                        .header("Authorization", "Bearer " + signedToken(List.of(), 7))
                        .header("Idempotency-Key", "a0000000-0000-4000-8000-000000000001")
                        .header("If-Match", "\"2\""))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("TRADE_ORDER_STATE_INVALID"));
        org.mockito.Mockito.verify(orders).confirmReceipt(SUBJECT_ID, orderId, 2);
        org.mockito.Mockito.reset(orders);
    }

    // 买家只取自令牌；商家操作员调买家接口、客户调平台登记接口都是 403。
    @Test
    void tradeRoutesUseTheSubjectAndRolesOfTheToken() throws Exception {
        TradeOrderService orders = applicationContext.getBean(TradeOrderService.class);
        org.mockito.Mockito.clearInvocations(orders);
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);

        mockMvc.perform(get("/api/v1/trade/orders")
                        .param("buyerId", "11111111-1111-1111-1111-222222222222")
                        .header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(orders).list(SUBJECT_ID, null, 1, 20);

        mockMvc.perform(get("/api/v1/trade/orders")
                        .header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        mockMvc.perform(put("/api/v1/platform/trade/merchant-accounts/" + ORGANIZATION_ID)
                        .header("Authorization", "Bearer " + customerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subMchid\":\"1900000109\",\"active\":true}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));

        org.mockito.Mockito.verifyNoMoreInteractions(orders);
    }

    // 发起支付和查单：要登录和客户角色，买家只取自令牌；商家操作员调用是 403，服务一次都不调。
    @Test
    void paymentRoutesNeedACustomerAndUseTheSubjectOfTheToken() throws Exception {
        TradePaymentService payments = applicationContext.getBean(TradePaymentService.class);
        org.mockito.Mockito.clearInvocations(payments);
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);
        UUID orderId = UUID.fromString("e1000000-0000-4000-8000-000000000001");
        UUID key = UUID.fromString("a0000000-0000-4000-8000-000000000001");
        String order = "/api/v1/trade/orders/" + orderId;

        for (var request : List.of(
                post(order + "/payments")
                        .header("Idempotency-Key", key.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"channel\":\"WECHAT_APP\"}"),
                post(order + "/payment-check"))) {
            mockMvc.perform(request.header("Authorization", "Bearer " + operatorToken))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        }
        org.mockito.Mockito.verifyNoInteractions(payments);

        mockMvc.perform(post(order + "/payments")
                        .header("Authorization", "Bearer " + customerToken)
                        .header("Idempotency-Key", key.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"channel\":\"WECHAT_APP\",\"buyerId\":\"11111111-1111-1111-1111-222222222222\"}"))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(payments).launch(SUBJECT_ID, orderId, key, "WECHAT_APP", null);
        org.mockito.Mockito.verifyNoMoreInteractions(payments);
    }

    // 微信支付回调不登录也能到达控制器：签名不对时是控制器按服务的结果回 401（微信的失败格式），不是登录拦截的 401。
    @Test
    void theWechatNotificationIsReachableWithoutALogin() throws Exception {
        TradePaymentService payments = applicationContext.getBean(TradePaymentService.class);
        org.mockito.Mockito.reset(payments);
        org.mockito.Mockito.when(payments.handleNotification(
                        org.mockito.ArgumentMatchers.anyMap(), org.mockito.ArgumentMatchers.anyString()))
                .thenReturn(TradePaymentService.NotificationResult.UNTRUSTED)
                .thenReturn(TradePaymentService.NotificationResult.ACKNOWLEDGED);
        String body = "{\"id\":\"EV-1\",\"event_type\":\"TRANSACTION.SUCCESS\"}";

        mockMvc.perform(post("/api/v1/trade/channels/wechat/notifications")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("Wechatpay-Serial", "PUB_KEY_ID_0001")
                        .header("Wechatpay-Signature", "bm90LWEtc2lnbmF0dXJl")
                        .header("Wechatpay-Timestamp", "1763483460")
                        .header("Wechatpay-Nonce", "nonce-1")
                        .content(body))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("FAIL"))
                .andExpect(header().doesNotExist("WWW-Authenticate"));
        // 没有 CSRF 令牌、没有会话也照样处理。
        mockMvc.perform(post("/api/v1/trade/channels/wechat/notifications")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isNoContent());

        org.mockito.Mockito.verify(payments, org.mockito.Mockito.times(2)).handleNotification(
                org.mockito.ArgumentMatchers.anyMap(), org.mockito.ArgumentMatchers.eq(body));
        org.mockito.Mockito.reset(payments);
    }

    // 登录后账号只取自令牌，请求里写别人的账号没有用；不是客户角色的账号一律 403，服务一次都不调。
    @Test
    void addressesAndCartUseTheSubjectOfTheToken() throws Exception {
        AccountAddressService addresses = applicationContext.getBean(AccountAddressService.class);
        MallCartService carts = applicationContext.getBean(MallCartService.class);
        org.mockito.Mockito.clearInvocations(addresses, carts);
        String customerToken = signedToken(List.of(), 7);
        Map<String, Object> operatorClaims = validClaims(List.of(), 7);
        operatorClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String operatorToken = signedToken(operatorClaims);
        String someoneElse = "11111111-1111-1111-1111-222222222222";
        String offerId = "c4000000-0000-4000-8000-000000000101";

        mockMvc.perform(get("/api/v1/account/addresses")
                        .param("ownerId", someoneElse)
                        .header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/mall/cart/count")
                        .param("cityCode", "370500")
                        .param("accountId", someoneElse)
                        .header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/mall/cart/items")
                        .header("Authorization", "Bearer " + customerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"offerId\":\"" + offerId + "\",\"quantity\":1,\"cityCode\":\"370500\","
                                + "\"accountId\":\"" + someoneElse + "\"}"))
                .andExpect(status().isCreated());

        org.mockito.Mockito.verify(addresses).list(SUBJECT_ID);
        org.mockito.Mockito.verify(carts).count(SUBJECT_ID, "370500");
        org.mockito.Mockito.verify(carts).add(SUBJECT_ID, UUID.fromString(offerId), 1, "370500");

        mockMvc.perform(get("/api/v1/account/addresses")
                        .header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        mockMvc.perform(get("/api/v1/mall/cart")
                        .param("cityCode", "370500")
                        .header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        mockMvc.perform(get("/api/v1/mall/checkout-preview")
                        .param("cityCode", "370500")
                        .param("offerId", offerId)
                        .param("quantity", "1")
                        .header("Authorization", "Bearer " + operatorToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        org.mockito.Mockito.verifyNoMoreInteractions(addresses, carts);
    }

    @Test
    void anonymousCityDirectoryOperationsArePublicButOtherCityOperationsRequireAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/platform/cities"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/platform/cities/370100/search-selections"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("COMMON_SERVICE_UNAVAILABLE"));

        mockMvc.perform(post("/api/v1/platform/cities"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    @Test
    void inspectionLanDiscoveryIsPublicAndIdentifiesThisService() throws Exception {
        mockMvc.perform(get("/api/v1/inspection/discovery"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.service").value("low-altitude-inspection"))
                .andExpect(jsonPath("$.contract").value("inspection-lan-discovery-v1"));
    }

    @Test
    void platformWeatherGetIsPublicCityInformation() throws Exception {
        mockMvc.perform(get("/api/v1/platform/weather/current")
                        .param("cityName", "济南市"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("PLATFORM_WEATHER_UNAVAILABLE"));
    }

    @Test
    void configuredBrowserOriginCanCompleteAuthenticatedApiPreflight() throws Exception {
        mockMvc.perform(options("/api/v1/inspection/reservations")
                        .header("Origin", "http://127.0.0.1:4173")
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers",
                                "authorization,content-type,idempotency-key,if-match,x-request-id"))
                .andExpect(status().isOk())
                .andExpect(header().string(
                        "Access-Control-Allow-Origin",
                        "http://127.0.0.1:4173"))
                .andExpect(header().string(
                        "Access-Control-Allow-Headers",
                        org.hamcrest.Matchers.containsString("if-match")));
    }

    @Test
    void malformedTokenIsRejectedWithApiError() throws Exception {
        mockMvc.perform(get("/test/security/authenticated")
                        .header("Authorization", "Bearer not-a-jwt"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    @Test
    void tokenWithWrongSignatureIsRejected() throws Exception {
        assertUnauthorized(signedToken(validClaims(List.of(), 7),
                "fedcba9876543210fedcba9876543210".getBytes(StandardCharsets.UTF_8),
                Instant.now().plusSeconds(300)));
    }

    @Test
    void expiredTokenIsRejected() throws Exception {
        assertUnauthorized(signedToken(validClaims(List.of(), 7), hmacKey(), Instant.now().minusSeconds(1)));
    }

    @Test
    void authenticatedSubjectWithoutPermissionIsForbidden() throws Exception {
        mockMvc.perform(get("/test/security/permission")
                        .header("Authorization", "Bearer " + signedToken(List.of(), 7)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
    }

    @Test
    void authenticatedSubjectWithPermissionIsAllowed() throws Exception {
        mockMvc.perform(get("/test/security/permission")
                        .header("Authorization", "Bearer " + signedToken(List.of(PermissionCode.INSPECTION_RESERVATION_CREATE), 7)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.subjectId").value(SUBJECT_ID.toString()));
    }

    @Test
    void tokenWithStaleTokenVersionIsRejected() throws Exception {
        mockMvc.perform(get("/test/security/authenticated")
                        .header("Authorization", "Bearer " + signedToken(List.of(), 6)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    @Test
    void mismatchedSubjectIdClaimIsRejected() throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.put("subjectId", "33333333-3333-3333-3333-333333333333");

        assertUnauthorized(signedToken(claims));
    }

    @Test
    void missingSubjectIdClaimIsRejected() throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.remove("subjectId");

        assertUnauthorized(signedToken(claims));
    }

    @Test
    void missingSubjectClaimIsRejected() throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.remove("sub");

        assertUnauthorized(signedToken(claims));
    }

    @Test
    void nonUuidSubjectClaimIsRejected() throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.put("sub", "not-a-uuid");

        assertUnauthorized(signedToken(claims));
    }

    @Test
    void invalidOrganizationIdClaimIsRejected() throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.put("organizationId", "not-a-uuid");

        assertUnauthorized(signedToken(claims));
    }

    @Test
    void nonStringRoleCollectionIsRejected() throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.put("roles", List.of("CUSTOMER", 1));

        assertUnauthorized(signedToken(claims));
    }

    @Test
    void missingRolesClaimIsRejected() throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.remove("roles");

        assertUnauthorized(signedToken(claims));
    }

    @Test
    void nonStringPermissionCollectionIsRejected() throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.put("permissions", List.of(PermissionCode.INSPECTION_RESERVATION_CREATE, 1));

        assertUnauthorized(signedToken(claims));
    }

    @Test
    void missingPermissionsClaimIsRejected() throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.remove("permissions");

        assertUnauthorized(signedToken(claims));
    }

    @Test
    void fractionalTokenVersionIsRejected() throws Exception {
        Map<String, Object> claims = validClaims(List.of(), 7);
        claims.put("tokenVersion", 7.5D);

        assertUnauthorized(signedToken(claims));
    }

    @Test
    void negativeTokenVersionIsRejected() throws Exception {
        assertUnauthorized(signedToken(validClaims(List.of(), -1)));
    }

    @Test
    void testIdentityPortsReplaceTheProductionFallbackBeans() {
        org.assertj.core.api.Assertions.assertThat(applicationContext.getBeansOfType(IdentityAccountPort.class))
                .hasSize(1)
                .containsKey("testIdentityAccountPort");
        org.assertj.core.api.Assertions.assertThat(applicationContext.getBeansOfType(TokenVersionPort.class))
                .hasSize(1)
                .containsKey("testTokenVersionPort");
    }

    private String signedToken(List<String> permissions, int tokenVersion) throws Exception {
        return signedToken(validClaims(permissions, tokenVersion));
    }

    @Test
    void pilotWorkTokenCannotAccessPersonalOrProviderCommands() throws Exception {
        var claims = validClaims(List.of("inspection.pilot.work"), 7);
        claims.put("roles",List.of("PROVIDER_PILOT"));
        String bearer = "Bearer " + signedToken(claims);
        mockMvc.perform(get("/api/v1/pilot/security-test").header("Authorization",bearer))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/pilot/security-test").header("Authorization","Bearer " + signedToken(List.of(),7)))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/account/closure").header("Authorization",bearer))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/account/sms-codes").header("Authorization",bearer)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"purpose\":\"BIND_NEW\",\"phone\":\"13900000009\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/provider/pilots").header("Authorization",bearer))
                .andExpect(status().isForbidden());
    }

    private void assertUnauthorized(String token) throws Exception {
        mockMvc.perform(get("/test/security/authenticated")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    private void assertLoginIsUnauthorized(String loginName) throws Exception {
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"loginName\":\"" + loginName + "\",\"password\":\"test-password\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));
    }

    private Map<String, Object> validClaims(List<String> permissions, int tokenVersion) {
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("sub", SUBJECT_ID.toString());
        claims.put("subjectId", SUBJECT_ID.toString());
        claims.put("roles", List.of("CUSTOMER"));
        claims.put("organizationId", ORGANIZATION_ID.toString());
        claims.put("permissions", permissions);
        claims.put("tokenVersion", tokenVersion);
        return claims;
    }

    private String signedToken(Map<String, Object> claims) throws Exception {
        return signedToken(claims, hmacKey(), Instant.now().plusSeconds(300));
    }

    private String signedToken(
            Map<String, Object> claims,
            byte[] signingKey,
            Instant expiresAt
    ) throws Exception {
        JWTClaimsSet.Builder claimBuilder = new JWTClaimsSet.Builder()
                .issueTime(java.util.Date.from(Instant.now()))
                .expirationTime(java.util.Date.from(expiresAt));
        Object subject = claims.get("sub");
        if (subject instanceof String subjectValue) {
            claimBuilder.subject(subjectValue);
        }
        claims.forEach((name, value) -> {
            if (!"sub".equals(name)) {
                claimBuilder.claim(name, value);
            }
        });
        SignedJWT jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claimBuilder.build());
        jwt.sign(new MACSigner(signingKey));
        return jwt.serialize();
    }

    private byte[] hmacKey() {
        return Base64.getDecoder().decode(HMAC_BASE64_SECRET);
    }

    @Test
    void providerWorkbenchPendingNeedsAnActiveProviderOperatorWithOrganization() throws Exception {
        var service = applicationContext.getBean(
                com.lowaltitude.inspection.ops.dashboard.ProviderWorkbenchPendingService.class);
        org.mockito.Mockito.clearInvocations(service);

        mockMvc.perform(get("/api/v1/provider/workbench/pending"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("COMMON_UNAUTHORIZED"));

        for (String token : List.of(
                signedToken(List.of(), 7),
                tokenWithRoles(List.of("PLATFORM_OPERATOR")),
                tokenWithRoles(List.of("PLATFORM_SUPPORT")),
                tokenWithRoles(List.of("PROVIDER_PILOT"))
        )) {
            mockMvc.perform(get("/api/v1/provider/workbench/pending")
                            .header("Authorization", "Bearer " + token))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        }
        org.mockito.Mockito.verifyNoInteractions(service);

        Map<String, Object> providerClaims = validClaims(List.of(), 7);
        providerClaims.put("roles", List.of("PROVIDER_OPERATOR"));
        String providerToken = signedToken(providerClaims);
        mockMvc.perform(get("/api/v1/provider/workbench/pending")
                        .header("Authorization", "Bearer " + providerToken))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(service).pending(ORGANIZATION_ID, true, true);
    }

    @Test
    void presenceStaffAndOnlineDurationEnforceRoleBoundaries() throws Exception {
        String heartbeatJson = """
                {"clientInstanceId":"inst-12345678","terminal":"PILOT_ANDROID","idleSeconds":0,"mediaPlaying":false}
                """;
        String leaveJson = """
                {"clientInstanceId":"inst-12345678","terminal":"PILOT_ANDROID","reason":"FOREGROUND_LEAVE"}
                """;

        // 1. 心跳接口：匿名 401，客户、机构员工与飞手（PROVIDER_PILOT）均放行
        mockMvc.perform(post("/api/v1/presence/heartbeat").contentType(MediaType.APPLICATION_JSON).content(heartbeatJson))
                .andExpect(status().isUnauthorized());
        for (String token : List.of(
                signedToken(List.of(), 7),
                tokenWithRoles(List.of("PROVIDER_OPERATOR")),
                tokenWithRoles(List.of("PROVIDER_PILOT"))
        )) {
            mockMvc.perform(post("/api/v1/presence/heartbeat")
                            .header("Authorization", "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(heartbeatJson))
                    .andExpect(status().isOk());
            mockMvc.perform(post("/api/v1/presence/leave")
                            .header("Authorization", "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(leaveJson))
                    .andExpect(status().isNoContent());
        }

        // 2. 运营端在线时长看板：仅 PLATFORM_OPERATOR 可访问，PLATFORM_SUPPORT 与其他角色 403
        String opsUrl = "/api/v1/ops/online-duration/personal-customers?from=2026-12-01&to=2026-12-25";
        for (String forbidden : List.of(
                signedToken(List.of(), 7),
                tokenWithRoles(List.of("PLATFORM_SUPPORT")),
                tokenWithRoles(List.of("PROVIDER_OPERATOR", "PROVIDER_ADMIN")),
                tokenWithRoles(List.of("PROVIDER_PILOT"))
        )) {
            mockMvc.perform(get(opsUrl).header("Authorization", "Bearer " + forbidden))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        }
        mockMvc.perform(get(opsUrl).header("Authorization", "Bearer " + tokenWithRoles(List.of("PLATFORM_OPERATOR"))))
                .andExpect(status().isOk());

        // 3. 工作台员工管理与团队在线时长：仅 PROVIDER_ADMIN 可访问，普通员工 PROVIDER_OPERATOR 返回 403
        String staffUrl = "/api/v1/provider/staff";
        String wbDurationUrl = "/api/v1/provider/online-duration/members?from=2026-12-01&to=2026-12-25";
        for (String forbidden : List.of(
                signedToken(List.of(), 7),
                tokenWithRoles(List.of("PROVIDER_OPERATOR")),
                tokenWithRoles(List.of("PLATFORM_OPERATOR")),
                tokenWithRoles(List.of("PROVIDER_PILOT"))
        )) {
            mockMvc.perform(get(staffUrl).header("Authorization", "Bearer " + forbidden))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
            mockMvc.perform(get(wbDurationUrl).header("Authorization", "Bearer " + forbidden))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        }
        String adminToken = tokenWithRoles(List.of("PROVIDER_OPERATOR", "PROVIDER_ADMIN"));
        mockMvc.perform(get(staffUrl).header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());
        mockMvc.perform(get(wbDurationUrl).header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());
    }

    @TestConfiguration(proxyBeanMethods = false)
    @Import(SecurityProbeController.class)
    static class SecurityProbeConfiguration {
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class TestIdentityConfiguration {

        @Bean
        @Primary
        IdentityAccountPort testIdentityAccountPort(PasswordEncoder passwordEncoder) {
            return new IdentityAccountPort() {
                @Override
                public java.util.Optional<IdentityAccount> findByLoginName(String loginName) {
                    return switch (loginName) {
                        case "test-user" -> java.util.Optional.of(account(passwordEncoder, loginName, IdentityAccountStatus.ACTIVE));
                        case "locked-user" -> java.util.Optional.of(account(passwordEncoder, loginName, IdentityAccountStatus.LOCKED));
                        case "disabled-user" -> java.util.Optional.of(account(passwordEncoder, loginName, IdentityAccountStatus.DISABLED));
                        default -> java.util.Optional.empty();
                    };
                }

                // Renewal re-reads the account by subject: the active test user.
                @Override
                public java.util.Optional<IdentityAccount> findBySubjectId(UUID subjectId) {
                    return SUBJECT_ID.equals(subjectId)
                            ? java.util.Optional.of(account(passwordEncoder, "test-user", IdentityAccountStatus.ACTIVE))
                            : java.util.Optional.empty();
                }
            };
        }

        @Bean
        @Primary
        InMemoryRefreshTokenPort testRefreshTokenPort() {
            return REFRESH_TOKENS;
        }

        // Only the signed-in subject has a profile; the name deliberately differs from the login name.
        @Bean
        @Primary
        IdentityProfilePort testIdentityProfilePort() {
            return subjectId -> PROFILE_PRESENT.get() && SUBJECT_ID.equals(subjectId)
                    ? java.util.Optional.of(new IdentityProfile(SUBJECT_ID, "测试客户", "测试客户单位", "CUSTOMER"))
                    : java.util.Optional.empty();
        }

        @Bean
        @Primary
        TokenVersionPort testTokenVersionPort() {
            return subjectId -> SUBJECT_ID.equals(subjectId)
                    ? java.util.OptionalInt.of(7)
                    : java.util.OptionalInt.empty();
        }

        @Bean
        ReservationApplicationService testReservationApplicationService() {
            return org.mockito.Mockito.mock(ReservationApplicationService.class);
        }

        @Bean
        InspectionServiceCatalogReadService testInspectionServiceCatalogReadService() {
            return org.mockito.Mockito.mock(InspectionServiceCatalogReadService.class);
        }

        @Bean
        ActivityCatalogReadService testActivityCatalogReadService() {
            return org.mockito.Mockito.mock(ActivityCatalogReadService.class);
        }

        @Bean
        ActivityEnrollmentService testActivityEnrollmentService() {
            return org.mockito.Mockito.mock(ActivityEnrollmentService.class);
        }

        @Bean
        com.lowaltitude.inspection.activity.application.ActivityWaitlistService testActivityWaitlistService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.activity.application.ActivityWaitlistService.class);
        }

        @Bean
        com.lowaltitude.inspection.activity.application.ActivityResultService testActivityResultService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.activity.application.ActivityResultService.class);
        }

        @Bean
        com.lowaltitude.inspection.experience.application.VenueBookingService testVenueBookingService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.experience.application.VenueBookingService.class);
        }

        @Bean
        com.lowaltitude.inspection.experience.application.ExperienceRecordService testExperienceRecordService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.experience.application.ExperienceRecordService.class);
        }

        @Bean
        com.lowaltitude.inspection.content.application.ContentReadService testContentReadService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.content.application.ContentReadService.class);
        }

        @Bean
        com.lowaltitude.inspection.content.application.ContentVideoService testContentVideoService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.content.application.ContentVideoService.class);
        }

        @Bean
        com.lowaltitude.inspection.content.application.KnowledgeEngagementService testKnowledgeEngagementService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.content.application.KnowledgeEngagementService.class);
        }

        @Bean
        com.lowaltitude.inspection.content.application.KnowledgeSubmissionService testKnowledgeSubmissionService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.content.application.KnowledgeSubmissionService.class);
        }

        @Bean
        com.lowaltitude.inspection.content.application.ContentProfileService testContentProfileService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.content.application.ContentProfileService.class);
        }

        @Bean
        com.lowaltitude.inspection.content.application.ContentVideoSubmissionService testContentVideoSubmissionService() {
            return org.mockito.Mockito.mock(
                    com.lowaltitude.inspection.content.application.ContentVideoSubmissionService.class);
        }

        @Bean
        com.lowaltitude.inspection.support.application.SupportService testSupportService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.support.application.SupportService.class);
        }

        @Bean
        com.lowaltitude.inspection.favorite.application.FavoriteService testFavoriteService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.favorite.application.FavoriteService.class);
        }

        @Bean
        com.lowaltitude.inspection.course.application.CourseService testCourseService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.course.application.CourseService.class);
        }

        @Bean
        com.lowaltitude.inspection.mall.application.MallInquiryService testMallInquiryService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.mall.application.MallInquiryService.class);
        }

        @Bean
        com.lowaltitude.inspection.rental.application.RentalService testRentalService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.rental.application.RentalService.class);
        }

        @Bean
        com.lowaltitude.inspection.serviceorder.application.ServiceOrderService testServiceOrderService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.serviceorder.application.ServiceOrderService.class);
        }

        @Bean
        com.lowaltitude.inspection.proservice.application.ProviderProfileService testProviderProfileService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.proservice.application.ProviderProfileService.class);
        }

        @Bean
        com.lowaltitude.inspection.proservice.application.ProServiceReadService testProServiceReadService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.proservice.application.ProServiceReadService.class);
        }

        @Bean
        com.lowaltitude.inspection.demand.application.DemandService testDemandService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.demand.application.DemandService.class);
        }

        @Bean
        ExperienceCatalogReadService testExperienceCatalogReadService() {
            return org.mockito.Mockito.mock(ExperienceCatalogReadService.class);
        }

        @Bean
        MallCatalogReadService testMallCatalogReadService() {
            return org.mockito.Mockito.mock(MallCatalogReadService.class);
        }

        @Bean
        NotificationService testNotificationService() {
            return org.mockito.Mockito.mock(NotificationService.class);
        }

        @Bean
        com.lowaltitude.inspection.notification.application.NotificationPreferenceService
                testNotificationPreferenceService() {
            return org.mockito.Mockito.mock(
                    com.lowaltitude.inspection.notification.application.NotificationPreferenceService.class);
        }

        @Bean
        com.lowaltitude.inspection.notification.application.PushDeviceService testPushDeviceService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.notification.application.PushDeviceService.class);
        }

        @Bean
        com.lowaltitude.inspection.notification.application.SystemNoticeService testSystemNoticeService() {
            return org.mockito.Mockito.mock(com.lowaltitude.inspection.notification.application.SystemNoticeService.class);
        }

        @Bean
        AccountAddressService testAccountAddressService() {
            return org.mockito.Mockito.mock(AccountAddressService.class);
        }

        @Bean
        MallCartService testMallCartService() {
            return org.mockito.Mockito.mock(MallCartService.class);
        }

        @Bean
        TradeOrderService testTradeOrderService() {
            return org.mockito.Mockito.mock(TradeOrderService.class);
        }

        @Bean
        TradePaymentService testTradePaymentService() {
            return org.mockito.Mockito.mock(TradePaymentService.class);
        }

        @Bean
        TradeRefundService testTradeRefundService() {
            return org.mockito.Mockito.mock(TradeRefundService.class);
        }

        @Bean
        TradeReconciliationService testTradeReconciliationService() {
            return org.mockito.Mockito.mock(TradeReconciliationService.class);
        }

        @Bean
        TradeChannelCheckService testTradeChannelCheckService() {
            return org.mockito.Mockito.mock(TradeChannelCheckService.class);
        }

        @Bean
        CityDirectoryReadService testCityDirectoryReadService() {
            return new CityDirectoryReadService(new CityDirectoryReadService.CityDirectoryStore() {
                @Override
                public List<CityDirectoryReadService.StoredCity> findActiveCities() {
                    return List.of(new CityDirectoryReadService.StoredCity(
                            "370100", "济南", "jinan", "J", "370000", "山东", "shandong", "S", 1));
                }

                @Override
                public int incrementSearchCount(String cityCode) {
                    return "370100".equals(cityCode) ? 1 : 0;
                }
            });
        }

        private IdentityAccount account(
                PasswordEncoder passwordEncoder,
                String loginName,
                IdentityAccountStatus status
        ) {
            return new IdentityAccount(
                    SUBJECT_ID,
                    loginName,
                    passwordEncoder.encode("test-password"),
                    status,
                    java.util.Set.of("CUSTOMER"),
                    ORGANIZATION_ID,
                    java.util.Set.of(PermissionCode.INSPECTION_RESERVATION_CREATE),
                    7
            );
        }
    }

    @RestController
    static class SecurityProbeController {
        @GetMapping("/api/v1/pilot/security-test")
        Map<String, String> pilot(java.security.Principal principal) {
            return Map.of("subjectId",principal.getName());
        }

        @GetMapping("/test/security/authenticated")
        Map<String, String> authenticated(java.security.Principal principal) {
            return Map.of("subjectId", principal == null ? "anonymous" : principal.getName());
        }

        @GetMapping("/test/security/permission")
        @PreAuthorize("hasAuthority('inspection.reservation.create')")
        Map<String, String> permission(java.security.Principal principal) {
            return Map.of("subjectId", principal == null ? "anonymous" : principal.getName());
        }
    }
}
