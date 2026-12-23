package com.lowaltitude.inspection.ops.dashboard;

import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.Objects;
import java.util.UUID;

import com.lowaltitude.inspection.demand.infrastructure.persistence.DemandProviderPendingMapper;
import com.lowaltitude.inspection.infrastructure.persistence.InspectionProviderPendingMapper;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallProviderPendingMapper;
import com.lowaltitude.inspection.rental.infrastructure.persistence.RentalProviderPendingMapper;
import com.lowaltitude.inspection.serviceorder.infrastructure.persistence.ServiceOrderProviderPendingMapper;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeProviderPendingMapper;
import org.springframework.transaction.annotation.Transactional;

/**
 * 机构工作台（PROVIDER_OPERATOR）待办计数汇总（契约 contracts/openapi-provider-workbench-pending.yaml 1.0.0）。
 * 各业务模块只在自己的只读 Mapper 里按 organizationId 统计需商家/服务商立即处理的状态，这里按北京时间自然日拼装返回。
 */
public class ProviderWorkbenchPendingService {

    static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");

    private final TradeProviderPendingMapper trade;
    private final MallProviderPendingMapper mall;
    private final RentalProviderPendingMapper rental;
    private final InspectionProviderPendingMapper inspection;
    private final ServiceOrderProviderPendingMapper serviceOrders;
    private final DemandProviderPendingMapper demands;
    private final Clock clock;

    public ProviderWorkbenchPendingService(
            TradeProviderPendingMapper trade,
            MallProviderPendingMapper mall,
            RentalProviderPendingMapper rental,
            InspectionProviderPendingMapper inspection,
            ServiceOrderProviderPendingMapper serviceOrders,
            DemandProviderPendingMapper demands,
            Clock clock
    ) {
        this.trade = Objects.requireNonNull(trade);
        this.mall = Objects.requireNonNull(mall);
        this.rental = Objects.requireNonNull(rental);
        this.inspection = Objects.requireNonNull(inspection);
        this.serviceOrders = Objects.requireNonNull(serviceOrders);
        this.demands = Objects.requireNonNull(demands);
        this.clock = Objects.requireNonNull(clock);
    }

    public record ProviderWorkbenchPendingView(
            long mallOrdersToShip,
            long mallOrdersToPickup,
            long aftersalesPendingReview,
            long aftersalesReturnShipped,
            long mallInquiriesToQuote,
            long rentalOrdersToHandover,
            long rentalOrdersDueReturn,
            long rentalPickupRequests,
            long rentalUpcoming,
            long rentalCollectToday,
            long rentalStoreToday,
            long rentalOverdue,
            long rentalInquiriesToQuote,
            long inspectionAwaitingPlan,
            long inspectionInProgressTodo,
            long serviceOrdersAwaitingPlan,
            long serviceOrdersAwaitingStart,
            long serviceOrdersRework,
            long demandsToQuote
    ) {
    }

    @Transactional(readOnly = true)
    public ProviderWorkbenchPendingView pending(UUID organizationId, boolean merchant, boolean service) {
        Objects.requireNonNull(organizationId, "organizationId is required");
        OffsetDateTime now = OffsetDateTime.now(clock);
        LocalDate today = now.atZoneSameInstant(BEIJING).toLocalDate();

        TradeProviderPendingMapper.OrderPendingRow mallOrders = merchant ? trade.countPendingMallOrders(organizationId) : null;
        TradeProviderPendingMapper.AftersalePendingRow aftersales = merchant ? trade.countPendingAftersales(organizationId) : null;
        long mallInquiries = merchant ? mall.countPendingInquiries(organizationId, now) : 0;
        RentalProviderPendingMapper.OrderPendingRow rentalOrders = merchant ? rental.countPendingOrders(organizationId, today) : null;
        long rentalInquiries = merchant ? rental.countPendingInquiries(organizationId, now) : 0;
        InspectionProviderPendingMapper.PendingRow inspections = service ? inspection.countPendingReservations(organizationId) : null;
        ServiceOrderProviderPendingMapper.PendingRow orders = service ? serviceOrders.countPendingOrders(organizationId) : null;
        long invitedDemands = service ? demands.countPendingInvitedDemands(organizationId, now) : 0;

        return new ProviderWorkbenchPendingView(
                mallOrders == null ? 0 : mallOrders.toShip(),
                mallOrders == null ? 0 : mallOrders.toPickup(),
                aftersales == null ? 0 : aftersales.pendingReview(),
                aftersales == null ? 0 : aftersales.returnShipped(),
                mallInquiries,
                rentalOrders == null ? 0 : rentalOrders.toHandover(),
                rentalOrders == null ? 0 : rentalOrders.dueReturn(),
                rentalOrders == null ? 0 : rentalOrders.requests(),
                rentalOrders == null ? 0 : rentalOrders.upcoming(),
                rentalOrders == null ? 0 : rentalOrders.collectToday(),
                rentalOrders == null ? 0 : rentalOrders.storeToday(),
                rentalOrders == null ? 0 : rentalOrders.overdue(),
                rentalInquiries,
                inspections == null ? 0 : inspections.awaitingPlan(),
                inspections == null ? 0 : inspections.inProgressTodo(),
                orders == null ? 0 : orders.awaitingPlan(),
                orders == null ? 0 : orders.awaitingStart(),
                orders == null ? 0 : orders.rework(),
                invitedDemands
        );
    }
}
