package com.lowaltitude.inspection.trade.application;

import java.time.Clock;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.trade.application.TradeLogistics.Carrier;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Event;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Stage;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Summary;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Sync;
import com.lowaltitude.inspection.trade.infrastructure.kuaidi100.Kuaidi100Client;
import com.lowaltitude.inspection.trade.infrastructure.kuaidi100.Kuaidi100Push;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeLogisticsMapper;
import org.springframework.transaction.annotation.Transactional;

/** 试用阶段只允许显式授权的订单。读接口只查本地，订阅和收货确认互不驱动。 */
public class TradeLogisticsService {
    private final TradeLogisticsMapper mapper;
    private final Kuaidi100Client client;
    private final Set<UUID> trialOrders;
    private final Clock clock;

    TradeLogisticsService(TradeLogisticsMapper mapper, Kuaidi100Client client, Set<UUID> trialOrders, Clock clock) {
        if (trialOrders.size() > 100) throw new IllegalArgumentException("At most 100 trial orders");
        this.mapper = mapper;
        this.client = client;
        this.trialOrders = client.configured() ? Set.copyOf(trialOrders) : Set.of();
        this.clock = clock;
    }

    public boolean enabled() {
        return !trialOrders.isEmpty();
    }

    /** 重启时只补登记配置明确指定、已经发过货且尚未订阅的测试订单。 */
    public void registerTrialOrders() {
        for (UUID id : trialOrders) {
            var shipment = mapper.unregistered(id);
            if (shipment != null) enqueue(id, shipment.carrierName(), shipment.trackingNo());
        }
    }

    void enqueue(UUID id, String name, String trackingNo) {
        Carrier carrier = Carrier.find(name);
        if (trialOrders.contains(id) && carrier != null && valid(trackingNo)) {
            mapper.enqueue(id, UUID.randomUUID(), UUID.randomUUID(), carrier.code);
        }
    }

    private static boolean valid(String trackingNo) {
        return trackingNo != null && trackingNo.matches("[A-Za-z0-9-]{6,40}");
    }

    /** 领取和提交结果各自独立，不能把网络等待放进发货事务。 */
    public void dispatchOne() {
        if (!enabled()) return;
        var task = mapper.claim(trialOrders);
        if (task == null) return;
        Sync outcome = task.attempts() > 3 ? Sync.FAILED : client.subscribe(task);
        Instant retry = outcome == Sync.FAILED && task.attempts() < 3
                ? clock.instant().plusSeconds(task.attempts() == 1 ? 60 : 300) : null;
        mapper.dispatched(task, outcome, retry);
    }

    @Transactional
    public boolean receive(UUID subscriptionId, String param, String sign) {
        if (!enabled()) return false;
        var task = mapper.lock(subscriptionId);
        if (task == null || !trialOrders.contains(task.orderId())) return false;
        var push = Kuaidi100Push.verify(task, param, sign);
        if (push == null) return false;
        if (task.sync() == Sync.FINISHED) return true;
        int inserted = 0;
        for (Event event : push.events()) {
            inserted += mapper.append(task.orderId(), event, priority(event.stage()));
        }
        if (inserted > 0 || push.sync() != task.sync()) {
            mapper.received(task.orderId(), push.sync());
        }
        return true;
    }

    private static int priority(Stage stage) {
        return switch (stage) {
            case SIGNED, RETURNED -> 6;
            case RETURNING, READY_FOR_PICKUP, EXCEPTION -> 5;
            case DELIVERING -> 4;
            case IN_TRANSIT -> 3;
            case COLLECTED -> 2;
            case WAITING -> 1;
            default -> 0;
        };
    }

    Map<UUID, Summary> summaries(List<UUID> ids) {
        if (ids.isEmpty()) return Map.of();
        Map<UUID, Summary> result = new HashMap<>();
        for (var row : mapper.latest(ids)) {
            Event latest = row.id() == null ? null : new Event(row.id(), row.stage(), row.description(), row.occurredAt());
            Sync sync = trialOrders.contains(row.orderId()) || row.sync() == Sync.FINISHED ? row.sync() : Sync.DISABLED;
            result.put(row.orderId(), new Summary(sync, latest, row.syncedAt()));
        }
        return result;
    }

    static Summary fallback(String name, String trackingNo) {
        Sync sync = Carrier.find(name) == null ? Sync.UNSUPPORTED : valid(trackingNo) ? Sync.DISABLED : Sync.INVALID;
        return new Summary(sync, null, null);
    }

    List<Event> events(UUID orderId) {
        return mapper.events(orderId);
    }
}
