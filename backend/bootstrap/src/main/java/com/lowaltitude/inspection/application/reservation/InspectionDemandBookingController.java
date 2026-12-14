package com.lowaltitude.inspection.application.reservation;

import java.util.UUID;
import com.lowaltitude.inspection.application.reservation.InspectionReservationController.CreateReservationRequest;
import com.lowaltitude.inspection.demand.application.DemandException;
import com.lowaltitude.inspection.application.reservation.InspectionReservationController.Contact;
import com.lowaltitude.inspection.application.reservation.InspectionReservationController.Location;
import com.lowaltitude.inspection.application.reservation.ReservationApplicationService.SiteDetails;
import com.lowaltitude.inspection.application.reservation.InspectionReservationController.ReservationResponse;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/inspection")
public final class InspectionDemandBookingController {
    private final InspectionDemandBookingService service;

    public InspectionDemandBookingController(InspectionDemandBookingService service) {
        this.service = service;
    }

    @GetMapping("/demand-fulfillments/{demandId}")
    public InspectionDemandBookingService.Context preview(@PathVariable UUID demandId, Authentication authentication) {
        return service.preview(customer(authentication, "inspection.reservation.read.own").subjectId(), demandId);
    }

    @PostMapping("/demand-fulfillments/{demandId}")
    public ResponseEntity<ReservationResponse> book(@PathVariable UUID demandId,
            @RequestHeader("Idempotency-Key") UUID key, @RequestBody SiteRequest request,
            Authentication authentication) {
        var result = service.book(customer(authentication, "inspection.reservation.create"), demandId, key,
                request.toSite());
        return response(result);
    }

    @GetMapping("/demand-bookings/{demandId}")
    public InspectionDemandBookingService.Context legacyPreview(@PathVariable UUID demandId, Authentication authentication) {
        var context = preview(demandId, authentication);
        if (context.reservationId() == null) throw new DemandException(DemandException.Error.FULFILLMENT_CLIENT_OUTDATED);
        return context;
    }

    @PostMapping("/demand-bookings/{demandId}")
    public ResponseEntity<ReservationResponse> replayLegacy(@PathVariable UUID demandId,
            @RequestHeader("Idempotency-Key") UUID key, @RequestBody CreateReservationRequest request, Authentication authentication) {
        var subject = customer(authentication, "inspection.reservation.create");
        return response(service.replayLegacy(subject, demandId, key, request.toCommand()));
    }

    private static ResponseEntity<ReservationResponse> response(InspectionDemandBookingService.Result result) {
        return ResponseEntity.status(result.created() ? 201 : 200)
                .eTag(Integer.toString(result.reservation().version()))
                .body(ReservationResponse.from(result.reservation()));
    }

    public record SiteRequest(Location location, Contact contact) {
        SiteDetails toSite() {
            return new SiteDetails(location == null ? null : location.address(),
                    location == null ? null : location.longitude(), location == null ? null : location.latitude(),
                    contact == null ? null : contact.name(), contact == null ? null : contact.mobile());
        }
    }

    private static CurrentSubject customer(Authentication authentication, String permission) {
        CurrentSubject subject = InspectionReservationController.currentSubject(authentication);
        if (!subject.roles().contains("CUSTOMER") || !subject.permissions().contains(permission)) {
            throw new AccessDeniedException("customer reservation permission is required");
        }
        return subject;
    }
}
