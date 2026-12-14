package com.lowaltitude.inspection.application.reservation;

import com.lowaltitude.inspection.support.infrastructure.persistence.AgreementMapper;
import com.lowaltitude.inspection.support.infrastructure.persistence.AgreementMapper.Consent;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PublishedReservationAgreements implements ReservationAgreements {
    private final AgreementMapper agreements;

    public PublishedReservationAgreements(AgreementMapper agreements) {
        this.agreements = agreements;
    }

    public Consent status(UUID accountId) {
        var current = agreements.currentConsent(accountId);
        if (current == null) throw new Unavailable();
        return current;
    }

    @Transactional
    public Consent accept(UUID accountId, String userVersion, String privacyVersion) {
        agreements.accept(accountId, userVersion, privacyVersion);
        var current = status(accountId);
        if (!Objects.equals(userVersion, current.userAgreementVersion())
                || !Objects.equals(privacyVersion, current.privacyPolicyVersion()) || current.acceptedAt() == null) {
            throw new Changed();
        }
        return current;
    }

    @Override
    public String requireAcceptedVersion(UUID accountId) {
        var current = status(accountId);
        if (current.acceptedAt() == null) throw new Required();
        return current.userAgreementVersion();
    }

    public static final class Unavailable extends RuntimeException {}
    public static final class Changed extends RuntimeException {}
    public static final class Required extends RuntimeException {}
}
