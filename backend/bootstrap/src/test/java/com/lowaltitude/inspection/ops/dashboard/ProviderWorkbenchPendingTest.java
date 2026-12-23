package com.lowaltitude.inspection.ops.dashboard;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.lang.reflect.Method;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.demand.infrastructure.persistence.DemandProviderPendingMapper;
import com.lowaltitude.inspection.infrastructure.persistence.InspectionProviderPendingMapper;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallProviderPendingMapper;
import com.lowaltitude.inspection.ops.OpsContractChecker;
import com.lowaltitude.inspection.ops.OpsTestSupport;
import com.lowaltitude.inspection.rental.infrastructure.persistence.RentalProviderPendingMapper;
import com.lowaltitude.inspection.serviceorder.infrastructure.persistence.ServiceOrderProviderPendingMapper;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeProviderPendingMapper;
import org.apache.ibatis.annotations.Select;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;

class ProviderWorkbenchPendingTest {

    /** 北京时间 2026-12-23 00:15，UTC 仍是 2026-12-22 16:15。 */
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-22T16:15:00Z"), ZoneOffset.UTC);

    private final TradeProviderPendingMapper trade = mock(TradeProviderPendingMapper.class);
    private final MallProviderPendingMapper mall = mock(MallProviderPendingMapper.class);
    private final RentalProviderPendingMapper rental = mock(RentalProviderPendingMapper.class);
    private final InspectionProviderPendingMapper inspection = mock(InspectionProviderPendingMapper.class);
    private final ServiceOrderProviderPendingMapper serviceOrders = mock(ServiceOrderProviderPendingMapper.class);
    private final DemandProviderPendingMapper demands = mock(DemandProviderPendingMapper.class);
    private final ProviderWorkbenchPendingService service = new ProviderWorkbenchPendingService(
            trade, mall, rental, inspection, serviceOrders, demands, CLOCK);

    private static com.lowaltitude.inspection.bootstrap.security.WorkbenchAccess access() {
        var access = org.mockito.Mockito.mock(com.lowaltitude.inspection.bootstrap.security.WorkbenchAccess.class);
        when(access.has("MERCHANT")).thenReturn(true);
        when(access.has("SERVICE_PROVIDER")).thenReturn(true);
        return access;
    }

    @Test
    void aggregatesAllActionableQueuesForTheProviderOrganizationUsingBeijingToday() throws Exception {
        UUID orgId = OpsTestSupport.PROVIDER_ORG;
        OffsetDateTime now = OffsetDateTime.parse("2026-12-22T16:15:00Z");
        LocalDate beijingToday = LocalDate.parse("2026-12-23");

        when(trade.countPendingMallOrders(orgId)).thenReturn(new TradeProviderPendingMapper.OrderPendingRow(3, 2));
        when(trade.countPendingAftersales(orgId)).thenReturn(new TradeProviderPendingMapper.AftersalePendingRow(1, 4));
        when(mall.countPendingInquiries(orgId, now)).thenReturn(5L);
        when(rental.countPendingOrders(orgId, beijingToday)).thenReturn(new RentalProviderPendingMapper.OrderPendingRow(6, 7, 1, 2, 3, 3, 1));
        when(rental.countPendingInquiries(orgId, now)).thenReturn(8L);
        when(inspection.countPendingReservations(orgId)).thenReturn(new InspectionProviderPendingMapper.PendingRow(9, 10));
        when(serviceOrders.countPendingOrders(orgId)).thenReturn(new ServiceOrderProviderPendingMapper.PendingRow(11, 12, 13));
        when(demands.countPendingInvitedDemands(orgId, now)).thenReturn(14L);

        MockMvc mvc = OpsTestSupport.mockMvc(new ProviderWorkbenchPendingController(service, OpsTestSupport.actors(), access()));
        mvc.perform(get("/api/v1/provider/workbench/pending").principal(OpsTestSupport.provider()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mallOrdersToShip").value(3))
                .andExpect(jsonPath("$.mallOrdersToPickup").value(2))
                .andExpect(jsonPath("$.aftersalesPendingReview").value(1))
                .andExpect(jsonPath("$.aftersalesReturnShipped").value(4))
                .andExpect(jsonPath("$.mallInquiriesToQuote").value(5))
                .andExpect(jsonPath("$.rentalOrdersToHandover").value(6))
                .andExpect(jsonPath("$.rentalOrdersDueReturn").value(7))
                .andExpect(jsonPath("$.rentalPickupRequests").value(1))
                .andExpect(jsonPath("$.rentalUpcoming").value(2))
                .andExpect(jsonPath("$.rentalCollectToday").value(3))
                .andExpect(jsonPath("$.rentalStoreToday").value(3))
                .andExpect(jsonPath("$.rentalOverdue").value(1))
                .andExpect(jsonPath("$.rentalInquiriesToQuote").value(8))
                .andExpect(jsonPath("$.inspectionAwaitingPlan").value(9))
                .andExpect(jsonPath("$.inspectionInProgressTodo").value(10))
                .andExpect(jsonPath("$.serviceOrdersAwaitingPlan").value(11))
                .andExpect(jsonPath("$.serviceOrdersAwaitingStart").value(12))
                .andExpect(jsonPath("$.serviceOrdersRework").value(13))
                .andExpect(jsonPath("$.demandsToQuote").value(14));

        verify(rental).countPendingOrders(orgId, beijingToday);
    }

    @Test
    void rejectsPlatformStaffCustomersAndDisabledOperatorsBeforeCounting() throws Exception {
        MockMvc mvc = OpsTestSupport.mockMvc(new ProviderWorkbenchPendingController(service, OpsTestSupport.actors(), access()));
        for (var principal : List.of(
                OpsTestSupport.operator(),
                OpsTestSupport.support(),
                OpsTestSupport.signedIn(OpsTestSupport.OPERATOR_ID, "CUSTOMER"),
                OpsTestSupport.signedIn(UUID.randomUUID(), "PROVIDER_OPERATOR")
        )) {
            mvc.perform(get("/api/v1/provider/workbench/pending").principal(principal))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
        }
        verifyNoInteractions(trade, mall, rental, inspection, serviceOrders, demands);
    }

    @Test
    void mappersUseBoundParametersOnlyAndScopeEveryQueryToTheOrganization() {
        checkScopedSql(TradeProviderPendingMapper.class, "merchant_id = #{merchantId}");
        checkScopedSql(MallProviderPendingMapper.class, "v.merchant_id = #{merchantId}");
        checkScopedSql(RentalProviderPendingMapper.class, "merchant_id = #{merchantId}");
        checkScopedSql(InspectionProviderPendingMapper.class, "r.provider_id = #{providerId}");
        checkScopedSql(ServiceOrderProviderPendingMapper.class, "provider_id = #{providerId}");
        checkScopedSql(DemandProviderPendingMapper.class, "i.provider_id = #{providerId}");
    }

    @Test
    void contractMatchesTheController() {
        OpsContractChecker checker = new OpsContractChecker(
                "openapi-provider-workbench-pending.yaml",
                ProviderWorkbenchPendingController.class
        )
                .response("ProviderWorkbenchPending", ProviderWorkbenchPendingService.ProviderWorkbenchPendingView.class)
                .other("ApiError");

        assertThat(OpsContractChecker.map(checker.root().get("info")).get("version")).isEqualTo("1.1.0");
        assertThat(OpsContractChecker.map(OpsContractChecker.map(OpsContractChecker.map(checker.root().get("components"))
                .get("securitySchemes")).get("bearerAuth")))
                .isEqualTo(Map.of("type", "http", "scheme", "bearer", "bearerFormat", "JWT"));

        List<OpsContractChecker.Operation> operations = checker.operations();
        assertThat(operations).extracting(OpsContractChecker.Operation::key)
                .containsExactly("GET /api/v1/provider/workbench/pending");
        Map<String, Object> paths = OpsContractChecker.map(checker.root().get("paths"));
        assertThat(paths.keySet()).containsExactly("/api/v1/provider/workbench/pending");
        Map<String, Object> getItem = OpsContractChecker.map(
                OpsContractChecker.map(paths.get("/api/v1/provider/workbench/pending")).get("get"));
        assertThat(getItem.get("security")).isEqualTo(List.of(Map.of("bearerAuth", List.of())));
        assertThat(OpsContractChecker.map(getItem.get("responses")).keySet()).containsExactlyInAnyOrder("200", "401", "403");

        checker.verifyParameters();
        checker.verifyBodies();
        checker.verifyResponseObjects();
        checker.verifyRequestObjects();
        checker.verifyFieldTypes();
        checker.verifyEnums();
        checker.verifyEverySchemaIsCovered();
    }

    private static void checkScopedSql(Class<?> mapperType, String expectedScopeClause) {
        Method[] methods = Arrays.stream(mapperType.getDeclaredMethods())
                .filter(method -> !method.isSynthetic() && !method.isDefault())
                .toArray(Method[]::new);
        assertThat(methods).isNotEmpty();
        for (Method method : methods) {
            Select select = method.getAnnotation(Select.class);
            assertThat(select).as(mapperType.getSimpleName() + "." + method.getName()).isNotNull();
            String sql = String.join(" ", select.value());
            assertThat(sql).as(mapperType.getSimpleName() + "." + method.getName())
                    .doesNotContain("${")
                    .contains(expectedScopeClause);
        }
    }
}
