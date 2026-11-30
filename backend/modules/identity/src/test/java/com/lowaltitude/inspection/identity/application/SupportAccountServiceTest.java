package com.lowaltitude.inspection.identity.application;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.time.Clock;
import java.util.Base64;
import java.util.UUID;

import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.SupportAccountMapper;
import org.junit.jupiter.api.Test;

class SupportAccountServiceTest {
    private final UUID actor = UUID.randomUUID();
    private final UUID org = UUID.randomUUID();
    private final UUID user = UUID.randomUUID();
    private final UUID key = UUID.randomUUID();
    private final SupportAccountMapper managed = mock(SupportAccountMapper.class);
    private final OrganizationOnboardingMapper accounts = mock(OrganizationOnboardingMapper.class);
    private final SupportAccountService service = new SupportAccountService(accounts, managed, pass -> "digest",
            Clock.systemUTC(), Base64.getEncoder().encodeToString(new byte[32]));

    @Test void disabledOrNonPlatformOperatorsCannotManageAccounts() {
        assertThatThrownBy(() -> service.list(actor, 1, 20)).isInstanceOf(SupportAccountService.InactiveOperator.class);
        assertThatThrownBy(() -> service.disable(actor, user, key)).isInstanceOf(SupportAccountService.InactiveOperator.class);
        verifyNoInteractions(accounts);
        verify(managed, never()).lockStatus(any(), any());
    }

    @Test void refusesWeakPasswordsBeforeAnyWrite() {
        when(managed.operatorOrganization(actor)).thenReturn(org);
        assertThatIllegalArgumentException().isThrownBy(() -> service.create(actor, key, "helpdesk", "客服", "weak"));
        verifyNoInteractions(accounts);
    }

    @Test void existingLoginIsNeverConvertedToSupport() {
        when(managed.operatorOrganization(actor)).thenReturn(org);
        assertThatThrownBy(() -> service.create(actor, key, "helpdesk", "客服", "OnlyForUnit-839"))
                .isInstanceOfSatisfying(OnboardingException.class, e -> assertThat(e.error()).isEqualTo(OnboardingException.Error.LOGIN_NAME_TAKEN));
        verify(accounts, never()).grantRole(any(), any(), any());
        verify(managed, never()).register(any(), any(), any(), any(), any());
    }

    @Test void protectsUnmanagedAccountsAndIdempotentDisable() {
        when(managed.operatorOrganization(actor)).thenReturn(org);
        assertThatThrownBy(() -> service.disable(actor, actor, key)).isInstanceOf(OnboardingException.class);
        assertThatThrownBy(() -> service.disable(actor, user, key)).isInstanceOf(OnboardingException.class);
        when(managed.lockStatus(org, user)).thenReturn("DISABLED");
        service.disable(actor, user, key);
        verify(managed, never()).disable(any());
        verify(managed, never()).audit(any(), any(), any(), any(), any());
    }
}
