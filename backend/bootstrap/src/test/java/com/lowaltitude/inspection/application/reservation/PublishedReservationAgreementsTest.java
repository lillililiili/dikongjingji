package com.lowaltitude.inspection.application.reservation;

import com.lowaltitude.inspection.support.infrastructure.persistence.AgreementMapper;
import com.lowaltitude.inspection.support.infrastructure.persistence.AgreementMapper.Consent;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class PublishedReservationAgreementsTest {
    private final AgreementMapper mapper = mock(AgreementMapper.class);
    private final PublishedReservationAgreements policy = new PublishedReservationAgreements(mapper);
    private final UUID account = UUID.randomUUID();

    @Test
    void bothPublishedTextsAndTheCurrentAccountsAcceptanceAreRequired() {
        assertThatThrownBy(() -> policy.requireAcceptedVersion(account))
                .isInstanceOf(PublishedReservationAgreements.Unavailable.class);
        when(mapper.currentConsent(account)).thenReturn(new Consent("user-v2", "privacy-v3", null, null, null));
        assertThatThrownBy(() -> policy.requireAcceptedVersion(account))
                .isInstanceOf(PublishedReservationAgreements.Required.class);
        var saved = new Consent("user-v2", "privacy-v3", Instant.parse("2026-12-14T01:02:03Z"), "child-v1", null);
        when(mapper.currentConsent(account)).thenReturn(saved);
        assertThat(policy.requireAcceptedVersion(account)).isEqualTo("user-v2");
        assertThat(policy.accept(account, "user-v2", "privacy-v3", null)).isEqualTo(saved);
        verify(mapper).accept(account, "user-v2", "privacy-v3");
        verify(mapper, never()).acceptChildPrivacy(any(), any());
    }

    @Test
    void stalePrivacyVersionCannotConfirmTheCurrentPairEvenIfAlreadyAccepted() {
        when(mapper.currentConsent(account)).thenReturn(new Consent("v1", "v2", Instant.now(), null, null));
        assertThatThrownBy(() -> policy.accept(account, "v1", "v1", null)).isInstanceOf(PublishedReservationAgreements.Changed.class);
    }

    @Test
    void onlyTheExplicitlyConfirmedCurrentChildVersionCounts() {
        var saved = new Consent("v1", "v2", Instant.now(), "child-v2", Instant.now());
        when(mapper.currentConsent(account)).thenReturn(saved);
        assertThatThrownBy(() -> policy.accept(account, "v1", "v2", "child-v1"))
                .isInstanceOf(PublishedReservationAgreements.Changed.class);
        assertThat(policy.accept(account, "v1", "v2", "child-v2")).isEqualTo(saved);
        verify(mapper).acceptChildPrivacy(account, "child-v2");
    }
}
