package com.lowaltitude.inspection.serviceorder.application;

import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import java.util.UUID;

import com.lowaltitude.inspection.proservice.application.ProServicePorts;
import com.lowaltitude.inspection.identity.domain.AccountStatePort;
import com.lowaltitude.inspection.identity.domain.CurrentIdentity;
import com.lowaltitude.inspection.proservice.application.ProServiceReadService;
import com.lowaltitude.inspection.serviceorder.application.ServiceOrderException.Error;
import com.lowaltitude.inspection.serviceorder.application.ServiceOrderViews.ServiceOrderView;
import com.lowaltitude.inspection.serviceorder.infrastructure.persistence.ServiceBookingMapper;
import com.lowaltitude.inspection.serviceorder.infrastructure.persistence.ServiceOrderMapper;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class ServiceBookingService {
    private final ServiceBookingMapper bookings;
    private final ServiceOrderMapper orderMapper;
    private final ServiceOrderService orders;
    private final ProServiceReadService catalog;
    private final ProServicePorts.CityDirectory cities;
    private final AccountStatePort accounts;

    public ServiceBookingService(ServiceBookingMapper bookings, ServiceOrderMapper orderMapper, ServiceOrderService orders,
                                 ProServiceReadService catalog, ProServicePorts.CityDirectory cities, AccountStatePort accounts) {
        this.bookings = bookings;
        this.orderMapper = orderMapper;
        this.orders = orders;
        this.catalog = catalog;
        this.cities = cities;
        this.accounts = accounts;
    }

    @Transactional
    public Result book(UUID account, UUID key, Request request) {
        if (request == null || request.serviceId() == null || request.requestedVisitAt() == null) {
            throw new IllegalArgumentException("请选择服务和期望服务时间");
        }
        String city = ServiceOrderService.required(request.cityCode(), 16, "city");
        String address = ServiceOrderService.required(request.address(), 80, "address");
        String scope = ServiceOrderService.required(request.scope(), 60, "scope");
        OffsetDateTime time = request.requestedVisitAt().truncatedTo(ChronoUnit.MICROS);
        CurrentIdentity identity = accounts.currentIdentity(account);
        UUID organizationId = identity.isEnterprise() ? identity.enterpriseId() : null;

        bookings.lockKey(account, key);
        var prior = bookings.existing(account, key);
        if (prior != null) {
            if (!request.serviceId().equals(prior.serviceId()) || !city.equals(prior.cityCode())
                    || !address.equals(prior.address()) || !scope.equals(prior.scope())
                    || !time.isEqual(prior.requestedVisitAt()) || !Objects.equals(organizationId, prior.organizationId())) {
                throw new ServiceOrderException(Error.BOOKING_KEY_REUSED);
            }
            return new Result(orders.readMine(account, prior.id()), false);
        }

        OffsetDateTime now = orders.now();
        if (!time.isAfter(now)) {
            throw new IllegalArgumentException("请选择未来的服务时间");
        }
        var offer = catalog.lockInquiryOffer(request.serviceId(), city)
                .filter(item -> "RESERVE".equals(item.primaryAction()))
                .orElseThrow(() -> new ServiceOrderException(Error.BOOKING_UNAVAILABLE));
        String cityName = cities.cityName(city).orElseThrow(() -> new ServiceOrderException(Error.BOOKING_UNAVAILABLE));
        UUID id = UUID.randomUUID();
        bookings.insert(new ServiceBookingMapper.Booking(id, orders.newOrderNo(now), key, time, offer.serviceId(),
                account, identity.isEnterprise() ? "ORGANIZATION" : "PERSONAL", organizationId,
                identity.isEnterprise() ? identity.enterpriseName() : null, orders.displayName(account),
                offer.providerId(), offer.providerName(), offer.type(), offer.title(), city, cityName, address, scope, now));
        orderMapper.insertEvent(id, ServiceOrderCodes.ServiceOrderEventType.CREATED.name(), account, null, null, now);
        return new Result(orders.readMine(account, id), true);
    }

    public record Request(UUID serviceId, String cityCode, String address, String scope, OffsetDateTime requestedVisitAt) { }
    public record Result(ServiceOrderView order, boolean created) { }
}
