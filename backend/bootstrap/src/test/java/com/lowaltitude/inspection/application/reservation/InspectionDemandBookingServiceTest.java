package com.lowaltitude.inspection.application.reservation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.demand.application.DemandException;
import com.lowaltitude.inspection.demand.infrastructure.persistence.DemandBookingMapper;
import com.lowaltitude.inspection.demand.infrastructure.persistence.DemandMapper;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import com.lowaltitude.inspection.application.reservation.ReservationApplicationService.SiteDetails;
import org.junit.jupiter.api.Test;

class InspectionDemandBookingServiceTest {
    private final DemandMapper demands = mock(DemandMapper.class);
    private final DemandBookingMapper links = mock(DemandBookingMapper.class);
    private final ReservationApplicationService reservations = mock(ReservationApplicationService.class);
    private final InspectionDemandBookingService service =
            new InspectionDemandBookingService(demands, links, reservations);
    private final UUID demandId = UUID.randomUUID();
    private final UUID key = UUID.randomUUID();
    private final CurrentSubject customer = new CurrentSubject(UUID.randomUUID(), Set.of("CUSTOMER"),
            UUID.randomUUID(), Set.of("inspection.reservation.create", "inspection.reservation.read.own"), 0);
    private final DemandBookingMapper.Quote quote =
            new DemandBookingMapper.Quote(UUID.randomUUID(), 3, UUID.randomUUID(), "获选机构", 13500, "ROBOT", "作业方法", "三天内进场", 1, "报告", null, null, null);

    private void chosen() {
        DemandMapper.DemandRow row = mock(DemandMapper.DemandRow.class);
        when(row.id()).thenReturn(demandId);
        when(row.type()).thenReturn("INSPECTION");
        when(row.status()).thenReturn("CHOSEN");
        when(row.cityCode()).thenReturn("370500");
        when(row.chosenQuoteId()).thenReturn(quote.quoteId());
        when(row.chosenQuoteVersion()).thenReturn(quote.quoteVersion());
        when(demands.lockDemand(customer.subjectId(), demandId)).thenReturn(row);
        when(links.findChosen(demandId, quote.quoteId(), quote.quoteVersion())).thenReturn(quote);
    }

    private SiteDetails site(String address) {
        return new SiteDetails(address, 118.59, 37.46, "联系人", "13800000000");
    }

    @Test
    void completesChosenQuoteWithoutConsultingAnyCatalogOrSlot() {
        chosen();
        DemandMapper.DemandRow chosenRow = demands.lockDemand(customer.subjectId(), demandId);
        when(demands.findDemand(customer.subjectId(), demandId)).thenReturn(chosenRow);
        assertThat(service.preview(customer.subjectId(), demandId).serviceMethod()).isEqualTo("ROBOT");
        var site = site("作业地址");
        UUID id = UUID.randomUUID();
        when(links.lockEligibleProvider(quote.providerId())).thenReturn(true);
        when(reservations.createForChosenQuote(customer.subjectId(), quote.providerId(), quote.summary(),
                "370500", site, null, site.digest())).thenReturn(id);
        when(links.attachSite(demandId, id, customer.subjectId(), key, site.digest())).thenReturn(1);
        assertThat(service.book(customer, demandId, key, site).created()).isTrue();
        verify(reservations).read(customer, id);
        verify(reservations, never()).create(any(), any(), any());
    }

    @Test
    void retriesReopenTheOriginalAndDifferentSiteDoesNotReplaceIt() {
        chosen();
        var site = site("作业地址");
        UUID original = UUID.randomUUID();
        when(links.findLink(demandId)).thenReturn(new DemandBookingMapper.Link(original, site.digest()));
        assertThat(service.book(customer, demandId, UUID.randomUUID(), site).created()).isFalse();
        verify(reservations).read(customer, original);
        assertThatThrownBy(() -> service.book(customer, demandId, key, site("另一处作业地址")))
                .isInstanceOfSatisfying(DemandException.class, e -> assertThat(e.error()).isEqualTo(DemandException.Error.BOOKING_CONFLICT));
    }

    @Test
    void agreementFailureCannotAttachAnExecution() {
        chosen();
        when(links.lockEligibleProvider(quote.providerId())).thenReturn(true);
        when(reservations.createForChosenQuote(any(), any(), any(), any(), any(), any(), any()))
                .thenThrow(new PublishedReservationAgreements.Unavailable());
        assertThatThrownBy(() -> service.book(customer, demandId, key, site("作业地址")))
                .isInstanceOf(PublishedReservationAgreements.Unavailable.class);
        verify(links, never()).attachSite(any(), any(), any(), any(), any());
    }

    @Test
    void rejectsOtherDemandKeysAndUnavailableProviders() {
        chosen();
        when(links.findDemandByKey(customer.subjectId(), key)).thenReturn(UUID.randomUUID());
        assertThatThrownBy(() -> service.book(customer, demandId, key, site("作业地址")))
                .isInstanceOfSatisfying(DemandException.class,
                        e -> assertThat(e.error()).isEqualTo(DemandException.Error.IDEMPOTENCY_CONFLICT));
        assertThatThrownBy(() -> service.book(customer, demandId, UUID.randomUUID(), site("作业地址")))
                .isInstanceOfSatisfying(DemandException.class,
                        e -> assertThat(e.error()).isEqualTo(DemandException.Error.BOOKING_SERVICE_UNAVAILABLE));
        verifyNoInteractions(reservations);
    }
}
