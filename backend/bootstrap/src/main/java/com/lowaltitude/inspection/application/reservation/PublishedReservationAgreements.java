package com.lowaltitude.inspection.application.reservation;

import com.lowaltitude.inspection.support.infrastructure.persistence.AgreementMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

@Component
public final class PublishedReservationAgreements implements ReservationAgreements {
    private final AgreementMapper agreements;
    private final boolean required;

    public PublishedReservationAgreements(AgreementMapper agreements, Environment environment,
            @Value("${inspection.reservation.require-published-agreements:false}") boolean requiredInPreview) {
        this.agreements = agreements;
        this.required = requiredInPreview || environment.acceptsProfiles(Profiles.of("prod", "staging"));
    }

    @Override
    public void requireAcceptedVersion(String version) {
        if (!required) return;
        var current = agreements.currentBookingVersions();
        if (current.size() != 2) throw new Unavailable();
        if (current.stream().noneMatch(row -> "USER_AGREEMENT".equals(row.doc()) && version.equals(row.version()))) {
            throw new Changed();
        }
    }

    public static final class Unavailable extends RuntimeException {}
    public static final class Changed extends RuntimeException {}
}
