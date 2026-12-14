package com.lowaltitude.inspection.serviceorder.application;

import java.util.UUID;

import com.lowaltitude.inspection.serviceorder.application.ServiceOrderViews.ServiceOrderView;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public final class ServiceBookingController {
    private final ServiceBookingService bookings;

    public ServiceBookingController(ServiceBookingService bookings) {
        this.bookings = bookings;
    }

    @PostMapping("/api/v1/service-orders/bookings")
    public ResponseEntity<ServiceOrderView> book(Authentication authentication, @RequestHeader("Idempotency-Key") UUID key,
                                                 @RequestBody ServiceBookingService.Request request) {
        var result = bookings.book(ServiceOrderSubjects.customer(authentication).subjectId(), key, request);
        return ResponseEntity.status(result.created() ? 201 : 200)
                .eTag(Integer.toString(result.order().version())).body(result.order());
    }
}
