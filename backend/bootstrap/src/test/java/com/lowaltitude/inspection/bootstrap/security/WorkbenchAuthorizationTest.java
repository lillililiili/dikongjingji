package com.lowaltitude.inspection.bootstrap.security;

import java.util.Set;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class WorkbenchAuthorizationTest {
    @Test
    void eachBusinessRequiresItsOwnGrant() {
        var merchant = Set.of("MERCHANT");
        var service = Set.of("SERVICE_PROVIDER");
        var both = Set.of("MERCHANT", "SERVICE_PROVIDER");
        for (String path : new String[]{"catalog/products", "trade/orders", "rental-orders", "mall/inquiries", "mall/merchant-profile"}) {
            assertThat(allowed(path, merchant)).isTrue();
            assertThat(allowed(path, service)).isFalse();
            assertThat(allowed(path, both)).isTrue();
        }
        for (String path : new String[]{"inspection/services", "service-orders", "demands", "pilots", "pro-services", "profile"}) {
            assertThat(allowed(path, service)).isTrue();
            assertThat(allowed(path, merchant)).isFalse();
            assertThat(allowed(path, both)).isTrue();
        }
        assertThat(allowed("organization/qualification", Set.of())).isTrue();
        assertThat(allowed("conversations", Set.of())).isFalse();
        assertThat(allowed("activities", both)).isFalse();
        assertThat(allowed("venues", both)).isFalse();
        assertThat(allowed("new-business", both)).isFalse();
        assertThat(allowed("activities", Set.of("ACTIVITY_ORGANIZER"))).isTrue();
        assertThat(allowed("venue-bookings", Set.of("VENUE_OPERATOR"))).isTrue();
        assertThat(WorkbenchAuthorization.permits("/api/v1/venue-checkins", Set.of("ACTIVITY_ORGANIZER"))).isFalse();
    }

    private boolean allowed(String path, Set<String> grants) {
        return WorkbenchAuthorization.permits("/api/v1/provider/" + path, grants);
    }
}
