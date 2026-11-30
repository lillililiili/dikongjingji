package com.lowaltitude.inspection.application.reservation;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import java.util.List;
import com.lowaltitude.inspection.support.infrastructure.persistence.AgreementMapper;
import com.lowaltitude.inspection.support.infrastructure.persistence.AgreementMapper.DocumentVersion;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class PublishedReservationAgreementsTest {
    private final AgreementMapper mapper = mock(AgreementMapper.class);
    private final MockEnvironment environment = new MockEnvironment();
    private final DocumentVersion user = new DocumentVersion("USER_AGREEMENT", "v2");
    private final DocumentVersion privacy = new DocumentVersion("PRIVACY_POLICY", "v1");

    @Test
    void releaseRejectsMissingDocumentsAndStaleVersionsAndAllowsTheEffectiveVersion() {
        for (String profile : List.of("prod", "staging")) {
            environment.setActiveProfiles("dev", profile);
            var policy = new PublishedReservationAgreements(mapper, environment, false);
            for (var incomplete : List.of(List.of(user), List.of(privacy), List.<DocumentVersion>of())) {
                when(mapper.currentBookingVersions()).thenReturn(incomplete);
                assertThatThrownBy(() -> policy.requireAcceptedVersion("v2"))
                        .isInstanceOf(PublishedReservationAgreements.Unavailable.class);
            }
            when(mapper.currentBookingVersions()).thenReturn(List.of(privacy, user));
            assertThatThrownBy(() -> policy.requireAcceptedVersion("v1"))
                    .isInstanceOf(PublishedReservationAgreements.Changed.class);
            policy.requireAcceptedVersion("v2");
        }
    }

    @Test
    void previewKeepsTheLegacyContractUnlessAcceptanceExplicitlyEnablesTheReleasePolicy() {
        environment.setActiveProfiles("dev");
        new PublishedReservationAgreements(mapper, environment, false).requireAcceptedVersion("legacy");
        verifyNoInteractions(mapper);
        var acceptance = new PublishedReservationAgreements(mapper, environment, true);
        assertThatThrownBy(() -> acceptance.requireAcceptedVersion("v2"))
                .isInstanceOf(PublishedReservationAgreements.Unavailable.class);
    }
}
