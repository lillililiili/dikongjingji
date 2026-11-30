package com.lowaltitude.inspection.application.serviceflow;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.application.reservation.AesGcmSensitiveDataCipher;
import com.lowaltitude.inspection.infrastructure.persistence.ServiceFlowPersistenceMapper;
import org.junit.jupiter.api.Test;

class PostgresPlanStoreTest {

    @Test
    void decryptsTheSameUtf8CiphertextRepresentationWrittenByReservationStore() {
        ServiceFlowPersistenceMapper mapper = mock(ServiceFlowPersistenceMapper.class);
        AesGcmSensitiveDataCipher cipher = new AesGcmSensitiveDataCipher(
                "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=");
        UUID reservationId = UUID.randomUUID();
        String encryptedAddress = cipher.encrypt("东营市黄河路88号");
        when(mapper.findReservation(reservationId)).thenReturn(Optional.of(
                new ServiceFlowPersistenceMapper.ReservationRow(
                        reservationId,
                        "IR1",
                        UUID.randomUUID(),
                        UUID.randomUUID(),
                        "SUBMITTED",
                        UUID.randomUUID(),
                        "输电线路无人机巡检",
                        null,
                        "370500",
                        encryptedAddress.getBytes(StandardCharsets.UTF_8),
                        118.5,
                        37.4,
                        18_600L,
                        0)));
        when(mapper.findReservationItems(reservationId)).thenReturn(List.of());

        PlanReservation reservation = new PostgresPlanStore(mapper, cipher)
                .findReservation(reservationId)
                .orElseThrow();

        assertThat(reservation.address()).isEqualTo("东营市黄河路88号");
    }

    // R6-4：方案和服务单里的服务商带出资质是否审核过，和名称同一个查询。
    @Test
    void providerSummaryCarriesWhetherTheQualificationWasReviewed() throws Exception {
        ServiceFlowPersistenceMapper mapper = mock(ServiceFlowPersistenceMapper.class);
        UUID reviewed = UUID.randomUUID();
        UUID unreviewed = UUID.randomUUID();
        when(mapper.findProvider(reviewed)).thenReturn(Optional.of(
                new ServiceFlowPersistenceMapper.ProviderRow(reviewed, "云翼科技", "企业认证", true)));
        when(mapper.findProvider(unreviewed)).thenReturn(Optional.of(
                new ServiceFlowPersistenceMapper.ProviderRow(unreviewed, "示例测绘服务商", null, false)));
        PostgresPlanStore store = new PostgresPlanStore(mapper, new AesGcmSensitiveDataCipher(
                "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="));

        assertThat(store.findProvider(reviewed))
                .contains(new ProviderSummary(reviewed, "云翼科技", "企业认证", true));
        assertThat(store.findProvider(unreviewed))
                .contains(new ProviderSummary(unreviewed, "示例测绘服务商", null, false));

        String sql = String.join("\n", ServiceFlowPersistenceMapper.class
                .getMethod("findProvider", UUID.class)
                .getAnnotation(org.apache.ibatis.annotations.Select.class)
                .value());
        assertThat(sql)
                .contains("o.qualification_reviewed_at IS NOT NULL qualification_reviewed")
                .contains("WHERE o.id = #{providerId}")
                .doesNotContain("${");
    }

    // 手机号注册自带的“个人客户”机构（PERSONAL-*）不是企业身份：方案页的客户方按个人显示。
    @Test
    void thePersonalCustomerOrganizationIsNotShownAsAnOrganization() {
        ServiceFlowPersistenceMapper mapper = mock(ServiceFlowPersistenceMapper.class);
        PostgresPlanStore store = new PostgresPlanStore(mapper, new AesGcmSensitiveDataCipher(
                "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="));
        UUID personal = UUID.randomUUID();
        UUID enterprise = UUID.randomUUID();
        when(mapper.findCustomerParty(personal)).thenReturn(Optional.of(
                new ServiceFlowPersistenceMapper.CustomerPartyRow("个人客户 138****1127", "PERSONAL-1127AB", "用户1127")));
        when(mapper.findCustomerParty(enterprise)).thenReturn(Optional.of(
                new ServiceFlowPersistenceMapper.CustomerPartyRow("东营港务物流", "CUST-DYGW", "王女士")));

        assertThat(store.findCustomerParty(personal)).hasValueSatisfying(party -> {
            assertThat(party.organizationName()).isNull();
            assertThat(party.operatorName()).isEqualTo("用户1127");
        });
        assertThat(store.findCustomerParty(enterprise)).hasValueSatisfying(party ->
                assertThat(party.organizationName()).isEqualTo("东营港务物流"));
    }
}
