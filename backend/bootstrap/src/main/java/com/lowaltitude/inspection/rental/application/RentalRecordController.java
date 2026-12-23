package com.lowaltitude.inspection.rental.application;

import com.lowaltitude.inspection.bootstrap.security.WorkbenchAccess;
import java.util.UUID;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public final class RentalRecordController {
    private static final String OPERATOR = "PLATFORM_OPERATOR";
    private final RentalService service;

    private final WorkbenchAccess access;

    public RentalRecordController(RentalService service, WorkbenchAccess access) {
        this.access = access;
        this.service = service;
    }

    record PickupRequest(java.time.OffsetDateTime pickupAt, UUID previousId) {}

    @PostMapping("/api/v1/rental-orders/{orderId}/return-appointments")
    public RentalOrderView bookPickup(Authentication auth, @PathVariable UUID orderId,
                                      @RequestBody PickupRequest body) {
        return service.bookPickup(RentalSubjects.customer(auth).subjectId(), orderId, body.pickupAt(), body.previousId());
    }

    @PostMapping("/api/v1/provider/rental-orders/{orderId}/return-appointments/{appointmentId}/confirm")
    public RentalOrderView confirmPickup(Authentication auth, @PathVariable UUID orderId, @PathVariable UUID appointmentId) {
        var subject = RentalSubjects.providerOperator(auth);
        return service.confirmPickup(subject.organizationId(), subject.subjectId(), orderId, appointmentId);
    }

    @PostMapping("/api/v1/rental-orders/{orderId}/records/{revision}/objections")
    public RentalOrderView object(Authentication auth, @PathVariable UUID orderId, @PathVariable UUID revision,
                                  @RequestBody ObjectionRequest body) {
        return service.objectToRecord(RentalSubjects.customer(auth).subjectId(), orderId, revision, body.reason());
    }

    @GetMapping("/api/v1/rental-orders/{orderId}/records/{revision}/proof")
    public RentalProofView proof(Authentication auth, @PathVariable UUID orderId, @PathVariable UUID revision,
                                 HttpServletResponse response) {
        response.setHeader("Cache-Control", "private, no-store");
        var user = RentalSubjects.of(auth);
        return service.proof(orderId, revision,
                user.roles().contains(RentalSubjects.CUSTOMER) ? user.subjectId() : null,
                user.roles().contains(RentalSubjects.PROVIDER_OPERATOR) && access.has("MERCHANT") ? user.organizationId() : null,
                user.roles().contains(OPERATOR));
    }

    @GetMapping("/api/v1/ops/rental-records")
    public RentalReviewPage pending(Authentication auth, @RequestParam(defaultValue = "1") int page,
                                    @RequestParam(defaultValue = "20") int size) {
        operator(auth);
        return service.reviewQueue(page, size);
    }

    @PostMapping("/api/v1/ops/rental-records/{orderId}/{revision}/review")
    public RentalRecordView review(Authentication auth, @PathVariable UUID orderId, @PathVariable UUID revision,
                                   @RequestBody ReviewRequest body) {
        return service.review(operator(auth), orderId, revision, body.decision(), body.reason());
    }

    private static UUID operator(Authentication auth) {
        var user = RentalSubjects.of(auth);
        if (!user.roles().contains(OPERATOR)) throw new RentalException(RentalException.Error.FORBIDDEN);
        return user.subjectId();
    }

    record ObjectionRequest(String reason) {
    }

    record ReviewRequest(String decision, String reason) {
    }
}
