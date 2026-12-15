package com.lowaltitude.inspection.application.reservation;

import java.time.LocalDate;
import java.util.UUID;

import com.lowaltitude.inspection.demand.application.DemandException;
import com.lowaltitude.inspection.demand.application.DemandException.Error;
import com.lowaltitude.inspection.demand.application.DemandType;
import com.lowaltitude.inspection.demand.infrastructure.persistence.DemandBookingMapper;
import com.lowaltitude.inspection.demand.infrastructure.persistence.DemandBookingMapper.Quote;
import com.lowaltitude.inspection.demand.infrastructure.persistence.DemandMapper;
import com.lowaltitude.inspection.demand.infrastructure.persistence.DemandMapper.DemandRow;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import com.lowaltitude.inspection.application.reservation.ReservationApplicationService.SiteDetails;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 选定报价时已建立需求履约单。补齐现场资料后进入巡检执行流程。 */
@Service
public class InspectionDemandBookingService {
    private final DemandMapper demands;
    private final DemandBookingMapper links;
    private final ReservationApplicationService reservations;

    public InspectionDemandBookingService(DemandMapper demands, DemandBookingMapper links,
                                         ReservationApplicationService reservations) {
        this.demands = demands;
        this.links = links;
        this.reservations = reservations;
    }

    @Transactional(readOnly = true)
    public Context preview(UUID customerId, UUID demandId) {
        DemandRow demand = demands.findDemand(customerId, demandId);
        Quote q = requireChosen(demand);
        return new Context(demand.id(), DemandType.INSPECTION.label() + "需求", demand.cityCode(), demand.address(),
                demand.scopeText(), demand.note(), demand.dueDate(), q.quoteId(), q.quoteVersion(), q.providerId(),
                q.providerName(), q.amountMinor(), q.serviceMethod(), q.summary(), demand.cityName(), q.longitude(), q.latitude(), q.scheduleText(), q.durationDays(), q.deliverablesText(), q.firstVisitDate(),
                demand.inspectionReservationId());
    }

    @Transactional
    public Result book(CurrentSubject customer, UUID demandId, UUID key, SiteDetails site) {
        UUID accountId = customer.subjectId();
        demands.lockAccount(accountId);
        DemandRow demand = demands.lockDemand(accountId, demandId);
        Quote q = requireChosen(demand);
        UUID previousDemand = links.findDemandByKey(accountId, key);
        if (previousDemand != null && !previousDemand.equals(demandId)) {
            throw new DemandException(Error.IDEMPOTENCY_CONFLICT);
        }
        String hash = site.digest();
        var existing = links.findLink(demandId);
        if (existing != null) {
            if (!hash.equals(existing.requestHash())) {
                throw new DemandException(Error.BOOKING_CONFLICT);
            }
            return new Result(reservations.read(customer, existing.reservationId()), false);
        }
        if (!links.lockEligibleProvider(q.providerId())) {
            throw new DemandException(Error.BOOKING_SERVICE_UNAVAILABLE);
        }
        UUID id = reservations.createForChosenQuote(accountId, q.providerId(), q.summary(), demand.cityCode(),
                site, demand.note(), hash);
        if (links.attachSite(demandId, id, accountId, key, hash) != 1) {
            throw new DemandException(Error.BOOKING_CONFLICT);
        }
        return new Result(reservations.read(customer, id), true);
    }

    @Transactional(readOnly = true)
    public Result replayLegacy(CurrentSubject customer, UUID demandId, UUID key, CreateReservationCommand command) {
        requireChosen(demands.findDemand(customer.subjectId(), demandId));
        var owner = links.findDemandByKey(customer.subjectId(), key);
        if (owner != null && !owner.equals(demandId)) throw new DemandException(Error.IDEMPOTENCY_CONFLICT);
        var old = links.findLink(demandId);
        if (old == null) throw new DemandException(Error.FULFILLMENT_CLIENT_OUTDATED);
        if (!old.requestHash().equals(ReservationApplicationService.digest(command))) {
            throw new DemandException(Error.BOOKING_CONFLICT);
        }
        return new Result(reservations.read(customer, old.reservationId()), false);
    }

    private Quote requireChosen(DemandRow demand) {
        if (demand == null) {
            throw new DemandException(Error.NOT_FOUND);
        }
        if (!"INSPECTION".equals(demand.type()) || !"CHOSEN".equals(demand.status())
                || demand.chosenQuoteId() == null || demand.chosenQuoteVersion() == null) {
            throw new DemandException(Error.STATE_INVALID);
        }
        Quote quote = links.findChosen(demand.id(), demand.chosenQuoteId(), demand.chosenQuoteVersion());
        if (quote == null) {
            throw new DemandException(Error.QUOTE_CHANGED);
        }
        return quote;
    }

    public record Context(UUID demandId, String title, String cityCode, String address, String scope, String note,
                          LocalDate dueDate, UUID quoteId, int quoteVersion, UUID providerId, String providerName,
                          long amountMinor, String serviceMethod, String summary, String cityName, Double longitude, Double latitude,
                          String scheduleText, int durationDays, String deliverablesText,
                          LocalDate firstVisitDate, UUID reservationId) { }

    public record Result(ReservationDetails reservation, boolean created) { }
}
