package com.lowaltitude.inspection.application.reservation;

/** Enforces the booking agreement policy for a new reservation inside its creation transaction. */
@FunctionalInterface
public interface ReservationAgreements {
    void requireAcceptedVersion(String version);
}
