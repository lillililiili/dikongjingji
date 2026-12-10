package com.lowaltitude.inspection.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.UUID;

import com.lowaltitude.inspection.identity.application.OpsProcurementService.AccountInput;
import com.lowaltitude.inspection.identity.application.OrganizationOnboardingService.Operator;
import com.lowaltitude.inspection.identity.application.account.AccountException;
import com.lowaltitude.inspection.identity.infrastructure.persistence.AccountMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProcurementMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProcurementMapper.Subject;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class OpsProcurementServiceTest {
    private static final UUID ORG = UUID.randomUUID();
    private static final UUID USER = UUID.randomUUID();
    private static final Operator OP = new Operator(UUID.randomUUID(), "运营");
    private static final String CODE = "90000000000000000X";
    private static final AccountInput EXISTING = new AccountInput("customer", false, null);
    private final ProcurementMapper mapper = mock(ProcurementMapper.class);
    private final OrganizationOnboardingMapper organizations = mock(OrganizationOnboardingMapper.class);
    private final AccountMapper accounts = mock(AccountMapper.class);
    private final OrganizationOnboardingService onboarding = mock(OrganizationOnboardingService.class);
    private final OpsProcurementService service = new OpsProcurementService(mapper, organizations, accounts, onboarding,
            raw -> "test-hash");

    @BeforeEach
    void accountAndSubject() {
        when(mapper.lockAccountByLogin("customer")).thenReturn(USER);
        when(organizations.lockOrganization(ORG)).thenReturn(ORG);
        when(mapper.bindCreditCode(ORG, CODE)).thenReturn(1);
        when(organizations.grantRole(USER, "CUSTOMER", null)).thenReturn(1);
        when(mapper.subject(ORG)).thenReturn(new Subject(true, true, CODE, CODE, CODE, "ACTIVE"));
    }

    @Test
    void firstAdminUsesTheExistingOperatingSubjectAndLogin() {
        when(accounts.hasCustomerRole(USER)).thenReturn(true);
        when(mapper.subject(ORG)).thenReturn(new Subject(true, true, CODE, CODE, null, null),
                new Subject(true, true, CODE, CODE, CODE, "ACTIVE"));
        var result = service.open(ORG, CODE, EXISTING, OP);
        assertThat(result.procurement().operating()).isTrue();
        assertThat(result.procurement().procurementEnabled()).isTrue();
        assertThat(result.initialPassword()).isNull();
        verify(accounts).insertEnterprise(eq(ORG), eq(CODE), eq(OP.accountId()), any(), any());
        verify(accounts).insertEnterpriseMember(eq(ORG), eq(USER), eq("ADMIN"), any());
        verify(organizations, never()).grantRole(any(), any(), any());
        verify(organizations, never()).bumpTokenVersion(any(), any());
        verifyNoInteractions(onboarding);
        verify(organizations, never()).insertMember(any(), any(), any());
    }

    @Test
    void existingOrHistoricOtherSubjectAndDifferentDissolvedCodesCannotBeClaimed() {
        when(mapper.hasOtherSubject(CODE, ORG)).thenReturn(true);
        assertThatThrownBy(() -> service.open(ORG, CODE, EXISTING, OP))
                .isInstanceOf(OpsException.class).hasMessage("OPS_PROCUREMENT_CREDIT_CONFLICT");
        when(mapper.hasOtherSubject(CODE, ORG)).thenReturn(false);
        when(mapper.subject(ORG)).thenReturn(new Subject(false, true, null, null, "911111111111111118", "DISSOLVED"));
        assertThatThrownBy(() -> service.open(ORG, CODE, EXISTING, OP))
                .isInstanceOf(OpsException.class).hasMessage("OPS_PROCUREMENT_CREDIT_CONFLICT");
        verify(accounts, never()).insertEnterpriseMember(any(), any(), any(), any());
    }

    @Test
    void reopensOnlyTheOriginalDissolvedProfile() {
        when(mapper.subject(ORG)).thenReturn(new Subject(true, true, CODE, CODE, CODE, "DISSOLVED"));
        when(mapper.reactivate(ORG, CODE)).thenReturn(1);
        service.open(ORG, CODE, EXISTING, OP);
        verify(mapper).reactivate(ORG, CODE);
        verify(accounts, never()).insertEnterprise(any(), any(), any(), any(), any());
        verify(accounts).insertEnterpriseMember(eq(ORG), eq(USER), eq("ADMIN"), any());
    }

    @Test
    void repeatGrantIsHarmlessAndDoesNotPromoteOrIssueNewCredentials() {
        when(accounts.findMemberRole(ORG, USER)).thenReturn("MEMBER");
        var retry = service.add(ORG, new AccountInput("customer", true, "甲"), "MEMBER", OP);
        assertThat(retry.initialPassword()).isNull();
        assertThatThrownBy(() -> service.add(ORG, EXISTING, "ADMIN", OP))
                .isInstanceOf(OpsException.class).hasMessage("OPS_PROCUREMENT_MEMBER_EXISTS");
        verify(accounts, never()).insertEnterpriseMember(any(), any(), any(), any());
        verifyNoInteractions(onboarding);
    }

    @Test
    void newMemberGetsAPersonalLoginAndNoOperatingRoles() {
        UUID personal = UUID.randomUUID();
        when(onboarding.initialPassword()).thenReturn("Temporary123");
        when(accounts.insertEnterpriseOrganization(startsWith("PERSONAL-"), anyString(), isNull(), any())).thenReturn(personal);
        when(organizations.insertAccount(eq("buyer-new"), eq("采购员"), eq("test-hash"), eq(personal), any())).thenReturn(USER);
        var result = service.add(ORG, new AccountInput("buyer-new", true, "采购员"), "MEMBER", OP);
        assertThat(result.initialPassword()).isEqualTo("Temporary123");
        verify(organizations).insertMember(eq(personal), eq(USER), any());
        verify(organizations).grantRole(USER, "CUSTOMER", null);
        verify(accounts).insertEnterpriseMember(eq(ORG), eq(USER), eq("MEMBER"), any());
        verify(organizations, never()).insertMember(eq(ORG), any(), any());
    }

    @Test
    void lastAdminCannotBeDemotedOrRevoked() {
        when(accounts.findMemberRole(ORG, USER)).thenReturn("ADMIN");
        when(accounts.countMembers(ORG, "ADMIN")).thenReturn(1);
        assertThatThrownBy(() -> service.changeRole(ORG, USER, "MEMBER", OP))
                .isInstanceOf(AccountException.class).hasMessage("ENTERPRISE_LAST_ADMIN");
        assertThatThrownBy(() -> service.remove(ORG, USER, OP))
                .isInstanceOf(AccountException.class).hasMessage("ENTERPRISE_LAST_ADMIN");
        verify(accounts, never()).endMembership(any(), any(), any(), any(), any());
    }

    @Test
    void removalClearsTheActingIdentityAndKeepsOtherRoles() {
        when(accounts.findMemberRole(ORG, USER)).thenReturn("MEMBER");
        service.remove(ORG, USER, OP);
        verify(accounts).endMembership(eq(ORG), eq(USER), eq("REMOVED"), eq(OP.accountId()), any());
        verify(accounts).clearActingOrganization(eq(ORG), eq(USER), any());
        verify(organizations, never()).revokeRole(any(), any(), any());
    }

    @Test
    void openingOperationsPreservesProcurementAndReopensPreviousQualificationForReview() {
        when(mapper.subject(ORG)).thenReturn(new Subject(false, true, CODE, CODE, CODE, "ACTIVE"),
                new Subject(true, true, CODE, CODE, CODE, "ACTIVE"));
        when(organizations.findQualification(ORG)).thenReturn(new OrganizationOnboardingMapper.QualificationRow(
                ORG, "主体", CODE, null, null, "APPROVED", null, null, null, 3, "甲"));
        when(mapper.startOperating(ORG)).thenReturn(1);
        var view = service.startOperating(ORG, OP);
        verify(onboarding).reopenMaterials(ORG, 3, false, OP);
        assertThat(view.operating()).isTrue();
        assertThat(view.procurementEnabled()).isTrue();
        verify(organizations, never()).grantRole(any(), any(), any());
    }
}
