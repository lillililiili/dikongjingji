package com.lowaltitude.inspection.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.time.Clock;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationImportMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper;
import org.junit.jupiter.api.Test;

class OrganizationImportIdentityTest {
    private static final String CREDIT = "91370500MA3C00000X";
    private static final OrganizationImportService.OrganizationInput ROW =
            new OrganizationImportService.OrganizationInput("SHOP", "企业原名", "ACTIVE", null, CREDIT);
    private static final OrganizationOnboardingService.Operator OP =
            new OrganizationOnboardingService.Operator(UUID.randomUUID(), "运营");
    private final OrganizationImportMapper imports = mock(OrganizationImportMapper.class);
    private final OrganizationOnboardingMapper organizations = mock(OrganizationOnboardingMapper.class);
    private final OrganizationImportService service = new OrganizationImportService(imports, organizations,
            mock(OrganizationOnboardingService.class), raw -> "test-hash", Clock.systemUTC());

    @Test
    void aCollisionFoundAtExecutionStopsBeforeAnyWritesOrGrants() {
        when(imports.identityIssues(anyList())).thenReturn(List.of(
                new OrganizationImportMapper.IdentityIssue("SHOP", "请使用原机构编号")));
        var operator = new OrganizationImportService.OperatorInput("SHOP", "tester", "员工", List.of("PROVIDER_OPERATOR"));
        assertThatThrownBy(() -> service.importOrganizations(List.of(ROW), List.of(operator), "导入", OP))
                .isInstanceOf(OnboardingException.class);
        var order = inOrder(imports, organizations);
        order.verify(imports).lockByCodes(List.of("SHOP"));
        order.verify(organizations).lockCreditCode(CREDIT);
        order.verify(imports).identityIssues(anyList());
        verify(imports, never()).insertOrganization(any(), any(), any(), any(), any(), any());
        verify(organizations, never()).grantRole(any(), any(), any());
    }

    @Test
    void bindsTheVerifiedCodeToTheOriginalOrganizationWithoutCreatingAnEnterpriseOrMember() {
        UUID id = UUID.randomUUID();
        when(imports.findByCode("SHOP")).thenReturn(new OrganizationImportMapper.OrganizationRef(id, "PROVIDER", "ACTIVE"));
        when(organizations.bindCreditCode(id, CREDIT)).thenReturn(1);
        var result = service.importOrganizations(List.of(ROW), List.of(), "导入", OP);
        verify(organizations).bindCreditCode(id, CREDIT);
        assertThat(result.written()).singleElement().satisfies(change -> {
            assertThat(change.targetId()).isEqualTo(id);
            assertThat(change.created()).isFalse();
        });
        verify(imports, never()).insertOrganization(any(), any(), any(), any(), any(), any());
        verify(organizations, never()).grantRole(any(), any(), any());
    }
}
