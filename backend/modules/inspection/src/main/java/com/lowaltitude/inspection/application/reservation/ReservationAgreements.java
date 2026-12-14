package com.lowaltitude.inspection.application.reservation;

import java.util.UUID;

/** Enforces the booking agreement policy for a new reservation inside its creation transaction. */
@FunctionalInterface
public interface ReservationAgreements {
    String requireAcceptedVersion(UUID accountId);
}
