package com.lowaltitude.inspection.application.serviceflow;

import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import com.lowaltitude.inspection.crew.CrewTasks;
import com.lowaltitude.inspection.serviceorder.application.ServiceOrderCodes.ServiceOrderStatus;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class FlightTasks {
    enum State { AVAILABLE, ASSIGNED, IN_PROGRESS, COMPLETED, CANCELLED }

    record Publish(String title, Instant plannedStartAt, UUID pilotId) {}

    record FlightTask(UUID id, UUID orderId, String title, Instant plannedStartAt, UUID pilotId,
                      String pilotName, State status, int version, boolean canTransfer, List<PilotTasks.Event> progress) {}

    private record Row(UUID id, UUID orderId, String title, Instant plannedStartAt, UUID pilotId,
                       String pilotName, boolean pilotDisabled, State status, int version, String deviceName,
                       String city, String type, ServiceOrderStatus orderStatus, String address,
                       String contactName, String deliverables) {
        FlightTask forWorkbench(List<PilotTasks.Event> events) {
            return new FlightTask(id, orderId, title, plannedStartAt, pilotId, pilotName, status, version,
                    status == State.IN_PROGRESS && pilotDisabled, events);
        }
    }

    private record OrderHead(boolean flightEligible, ServiceOrderStatus status) {}
    private static final String SELECT = """
            SELECT f.*,o.type,o.status order_status,o.city_name,o.address,o.contact_name,o.quote_deliverables,
                   u.display_name pilot_name,u.status='DISABLED' pilot_disabled
            FROM service_order_flight_task f JOIN service_order o ON o.id=f.order_id
            LEFT JOIN identity_user u ON u.id=f.pilot_id
            """;
    private static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");
    private final JdbcTemplate db;
    @org.springframework.beans.factory.annotation.Autowired
    private CrewTasks crew;

    private void requireOrdinary(UUID id) {
        if (crew != null && crew.guard(id).assigned())
            throw PilotProblem.conflict("指定作业需由服务商协调并经客户确认换人");
    }

    private final PilotAccounts accounts;
    private final PilotCommands commands;
    private final Clock clock;

    FlightTasks(JdbcTemplate db, PilotAccounts accounts, PilotCommands commands, Clock identityClock) {
        this.db = db;
        this.accounts = accounts;
        this.commands = commands;
        this.clock = identityClock;
    }

    @Transactional
    public List<FlightTask> list(CurrentSubject actor, UUID orderId) {
        commands.manage(actor);
        order(actor, orderId, false);
        List<Row> rows = db.query(SELECT + " WHERE o.provider_id=? AND o.flight_eligible AND f.order_id=? ORDER BY f.planned_start_at,f.id",
                this::map, actor.organizationId(), orderId);
        Map<UUID,List<PilotTasks.Event>> history = new HashMap<>();
        db.query("""
                SELECT e.task_id,e.event_code,e.message,e.occurred_at
                FROM service_order_flight_event e JOIN service_order_flight_task f ON f.id=e.task_id
                WHERE f.order_id=? ORDER BY e.id
                """, rs -> {
            history.computeIfAbsent(rs.getObject("task_id", UUID.class), ignored -> new ArrayList<>()).add(event(rs));
        }, orderId);
        return rows.stream().map(row -> row.forWorkbench(history.getOrDefault(row.id(), List.of()))).toList();
    }

    @Transactional
    public FlightTask publish(CurrentSubject actor, UUID orderId, UUID key, Publish body) {
        commands.manage(actor);
        if (body == null || body.title() == null || body.title().isBlank() || body.title().length() > 80
                || body.plannedStartAt() == null) throw new PlanValidationException();
        UUID receipt = commands.existing(actor, key, "FLIGHT_PUBLISH", orderId, body);
        if (receipt != null) return forWorkbench(actor, orderId, receipt);
        if (body.pilotId() != null) accounts.active(actor.organizationId(), body.pilotId());
        OrderHead head = order(actor, orderId, true);
        UUID id = UUID.randomUUID();
        UUID previous = commands.prior(actor, key, id, "FLIGHT_PUBLISH", orderId, body);
        if (previous != null) return forWorkbench(actor, orderId, previous);
        if (!head.flightEligible()) {
            throw PilotProblem.conflict("仅航拍和涉及无人机的测绘订单支持派发飞行作业");
        }
        requireDispatchable(head.status());
        UUID pilot = crew == null ? body.pilotId() : crew.assignFlight(orderId, id, body.pilotId());
        db.update("""
                INSERT INTO service_order_flight_task(id,order_id,title,planned_start_at,status,pilot_id)
                VALUES(?,?,?,?,?,?)
                """, id, orderId, body.title().strip(), Timestamp.from(body.plannedStartAt()),
                pilot == null ? State.AVAILABLE.name() : State.ASSIGNED.name(), pilot);
        append(id, actor, null, "PUBLISHED", "服务商已发布飞行作业");
        if (pilot != null) append(id, actor, pilot, "ASSIGNED", "服务商已指定飞手");
        return forWorkbench(actor, orderId, id);
    }

    @Transactional
    public FlightTask assign(CurrentSubject actor, UUID orderId, UUID id, UUID pilotId, int version, UUID key) {
        commands.manage(actor);
        String action = pilotId == null ? "RECALLED" : "ASSIGNED";
        UUID receipt = commands.existing(actor, key, "FLIGHT_" + action, orderId, id, pilotId, version);
        if (receipt != null) return forWorkbench(actor, orderId, receipt);
        if (pilotId != null) accounts.active(actor.organizationId(), pilotId);
        order(actor, orderId, true);
        Row row = task(actor, orderId, id, true);
        if (commands.prior(actor, key, id, "FLIGHT_" + action, orderId, id, pilotId, version) == null) {
            checkVersion(row, version);
            requireOrdinary(id);
            requireDispatchable(row.orderStatus());
            if (pilotId == null) {
                if (row.status() != State.ASSIGNED) throw PilotProblem.conflict("只能收回已指定或已接单的待开工作业");
                bind(row, actor, null, action, "服务商已收回作业");
            } else if (row.status() == State.IN_PROGRESS) {
                // Pin the old user's state until commit; a simultaneous reactivation must not allow stealing active work.
                boolean disabled = Boolean.TRUE.equals(db.queryForObject(
                        "SELECT status='DISABLED' FROM identity_user WHERE id=? FOR SHARE", Boolean.class, row.pilotId()));
                if (!disabled) throw PilotProblem.conflict("进行中的作业只能在原飞手停用后移交");
                db.update("UPDATE service_order_flight_task SET pilot_id=?,version=version+1 WHERE id=?", pilotId, id);
                append(id, actor, pilotId, action, "原飞手已停用，服务商已将进行中的作业移交给新飞手");
            } else {
                requireAvailable(row);
                bind(row, actor, pilotId, action, "服务商已指定飞手");
            }
        }
        return forWorkbench(actor, orderId, id);
    }

    @Transactional
    public FlightTask withdraw(CurrentSubject actor, UUID orderId, UUID id, int version, UUID key) {
        commands.manage(actor);
        order(actor, orderId, true);
        Row row = task(actor, orderId, id, true);
        if (commands.prior(actor, key, id, "FLIGHT_WITHDRAW", orderId, id, version) == null) {
            checkVersion(row, version);
            if (row.status() != State.AVAILABLE && row.status() != State.ASSIGNED)
                throw PilotProblem.conflict("只能撤销未开工的作业");
            changeStatus(id, State.CANCELLED);
            append(id, actor, row.pilotId(), "CANCELLED", "服务商已撤销作业");
        }
        return forWorkbench(actor, orderId, id);
    }

    @Transactional
    public void claim(CurrentSubject actor, UUID id, int version, UUID key, boolean release) {
        accounts.lockActive(actor);
        Row row = lockPilotTask(actor, id);
        String action = release ? "RELEASED" : "CLAIMED";
        if (commands.prior(actor, key, id, "FLIGHT_" + action, id, version) != null) return;
        requireOrdinary(id);
        requireDispatchable(row.orderStatus());
        if (release) {
            requireOwner(row, actor);
            if (row.status() != State.ASSIGNED || !releasable(row.plannedStartAt()))
                throw PilotProblem.conflict("当前不能自行放弃，请联系服务商操作员");
        } else {
            requireAvailable(row);
        }
        checkVersion(row, version);
        bind(row, actor, release ? null : actor.subjectId(), action, release ? "飞手已放弃作业" : "飞手已领取作业");
    }

    @Transactional
    public void progress(CurrentSubject actor, UUID id, int version, UUID key, PilotTasks.Progress body) {
        accounts.lockActive(actor);
        Row row = lockPilotTask(actor, id);
        requireOwner(row, actor);
        if (body == null || body.eventCode() == null || body.message() == null || body.message().isBlank()
                || body.message().length() > 500) throw new PlanValidationException();
        if (commands.prior(actor, key, id, "FLIGHT_PROGRESS", id, version, body) != null) return;
        if (!started(row.orderStatus())) throw PilotProblem.conflict("请服务商先确认整张服务订单开工");
        checkVersion(row, version);
        switch (body.eventCode()) {
            case SERVICE_STARTED -> {
                if (crew != null) crew.requireStart(id);
                if (row.status() != State.ASSIGNED) throw new VisitStateInvalidException();
                if (body.deviceName() == null || body.deviceName().isBlank() || body.deviceName().length() > 120)
                    throw new PlanValidationException();
                db.update("UPDATE service_order_flight_task SET device_name=?,status='IN_PROGRESS',version=version+1 WHERE id=?",
                        body.deviceName().strip(), id);
            }
            case SERVICE_PROGRESS, SERVICE_COMPLETED -> {
                if (row.status() != State.IN_PROGRESS) throw new VisitStateInvalidException();
                changeStatus(id, body.eventCode() == OrderProgressCode.SERVICE_COMPLETED ? State.COMPLETED : State.IN_PROGRESS);
            }
            default -> throw new PlanValidationException();
        }
        append(id, actor, actor.subjectId(), body.eventCode().name(), body.message().strip());
    }

    @Transactional
    public PilotTasks.Task detail(CurrentSubject actor, UUID id) {
        accounts.lockActive(actor);
        Row row = db.query(SELECT + """
                WHERE f.id=? AND o.provider_id=? AND o.paid_at IS NOT NULL AND o.status NOT IN ('CANCELLED','TERMINATED')
                  AND o.flight_eligible AND f.status<>'CANCELLED' AND (f.pilot_id=? OR f.status='AVAILABLE')
                FOR SHARE OF f
                """, this::map, id, actor.organizationId(), actor.subjectId()).stream().findFirst()
                .orElseThrow(PlanResourceNotFoundException::new);
        boolean mine = actor.subjectId().equals(row.pilotId());
        return pilotTask(row.id(), row.orderId(), row.title(), row.plannedStartAt(), row.status(), row.version(),
                row.city(), row.type(), row.orderStatus(), mine ? row : null, mine ? events(id) : List.of());
    }

    PilotTasks.Task summary(UUID id, UUID orderId, String title, Instant plannedStartAt, String status,
                            int version, String cityName, String serviceType, String orderStatus) {
        return pilotTask(id, orderId, title, plannedStartAt, State.valueOf(status), version, cityName, serviceType,
                ServiceOrderStatus.valueOf(orderStatus), null, List.of());
    }

    private PilotTasks.Task pilotTask(UUID id, UUID orderId, String title, Instant start, State status, int version,
                                     String city, String type, ServiceOrderStatus orderStatus, Row privateRow,
                                     List<PilotTasks.Event> events) {
        var guard = crew == null || status != State.ASSIGNED ? null : crew.guard(id);
        return new PilotTasks.Task(id, orderId, title, 0, start.atZone(BEIJING).toLocalDate(), start,
                city, List.of(), privateRow == null || privateRow.deliverables() == null
                        ? List.of() : List.of(privateRow.deliverables()),
                status == State.ASSIGNED ? "PENDING" : status.name(), version,
                status == State.ASSIGNED && releasable(start) && (guard == null || !guard.assigned()),
                status == State.ASSIGNED && started(orderStatus) && (guard == null || guard.ready()),
                privateRow == null ? null : privateRow.address(), privateRow == null ? null : privateRow.contactName(),
                null, events, privateRow == null ? null : privateRow.deviceName(), "PRO_SERVICE", type, orderStatus.name());
    }

    private boolean releasable(Instant start) {
        return clock.instant().isBefore(start.minus(Duration.ofHours(2)));
    }

    private static void requireOwner(Row row, CurrentSubject actor) {
        if (!actor.subjectId().equals(row.pilotId())) throw new PlanResourceNotFoundException();
    }

    private static void checkVersion(Row row, int version) {
        if (row.version() != version) throw new PlanVersionConflictException();
    }

    private static void requireAvailable(Row row) {
        if (row.status() != State.AVAILABLE) throw PilotProblem.conflict("这项作业已离开大厅，请刷新");
    }

    private static boolean started(ServiceOrderStatus status) {
        return status == ServiceOrderStatus.IN_SERVICE || status == ServiceOrderStatus.REWORK;
    }

    private static void requireDispatchable(ServiceOrderStatus status) {
        if (status != ServiceOrderStatus.AWAITING_START && !started(status))
            throw PilotProblem.conflict("当前服务订单状态不支持派工或接单");
    }

    private void bind(Row row, CurrentSubject actor, UUID target, String action, String message) {
        db.update("UPDATE service_order_flight_task SET status=?,pilot_id=?,version=version+1 WHERE id=?",
                target == null ? State.AVAILABLE.name() : State.ASSIGNED.name(), target, row.id());
        append(row.id(), actor, target == null ? row.pilotId() : target, action, message);
    }

    private void changeStatus(UUID id, State status) {
        db.update("UPDATE service_order_flight_task SET status=?,version=version+1 WHERE id=?", status.name(), id);
    }

    private void append(UUID id, CurrentSubject actor, UUID pilot, String action, String message) {
        db.update("""
                INSERT INTO service_order_flight_event(task_id,actor_id,pilot_id,event_code,message) VALUES(?,?,?,?,?)
                """, id, actor.subjectId(), pilot, action, message);
    }

    // Order first, then task: cancellation, termination and delivery serialize on the same order lock.
    private Row lockPilotTask(CurrentSubject actor, UUID id) {
        UUID orderId = db.query("""
                SELECT o.id FROM service_order o JOIN service_order_flight_task f ON f.order_id=o.id
                WHERE f.id=? AND o.provider_id=? FOR UPDATE OF o
                """, (rs,n) -> rs.getObject(1, UUID.class), id, actor.organizationId()).stream().findFirst()
                .orElseThrow(PlanResourceNotFoundException::new);
        return task(actor, orderId, id, true);
    }

    private OrderHead order(CurrentSubject actor, UUID orderId, boolean lock) {
        return db.query("SELECT flight_eligible, status FROM service_order WHERE id=? AND provider_id=?" + (lock ? " FOR UPDATE" : ""),
                (rs,n) -> new OrderHead(rs.getBoolean(1), ServiceOrderStatus.valueOf(rs.getString(2))), orderId, actor.organizationId()).stream().findFirst()
                .orElseThrow(PlanResourceNotFoundException::new);
    }

    private Row task(CurrentSubject actor, UUID orderId, UUID id, boolean lock) {
        return db.query(SELECT + " WHERE o.provider_id=? AND o.flight_eligible AND o.id=? AND f.id=?" + (lock ? " FOR UPDATE OF f" : ""),
                this::map, actor.organizationId(), orderId, id).stream().findFirst()
                .orElseThrow(PlanResourceNotFoundException::new);
    }

    private FlightTask forWorkbench(CurrentSubject actor, UUID orderId, UUID id) {
        return task(actor, orderId, id, false).forWorkbench(events(id));
    }

    private List<PilotTasks.Event> events(UUID id) {
        return db.query("""
                SELECT event_code,message,occurred_at FROM service_order_flight_event WHERE task_id=? ORDER BY id
                """, (rs,n) -> event(rs), id);
    }

    private static PilotTasks.Event event(ResultSet rs) throws SQLException {
        return new PilotTasks.Event(rs.getString("event_code"), rs.getString("message"), rs.getTimestamp("occurred_at").toInstant());
    }

    private Row map(ResultSet rs, int n) throws SQLException {
        return new Row(rs.getObject("id", UUID.class), rs.getObject("order_id", UUID.class), rs.getString("title"),
                rs.getTimestamp("planned_start_at").toInstant(), rs.getObject("pilot_id", UUID.class),
                rs.getString("pilot_name"), rs.getBoolean("pilot_disabled"), State.valueOf(rs.getString("status")), rs.getInt("version"),
                rs.getString("device_name"), rs.getString("city_name"), rs.getString("type"),
                ServiceOrderStatus.valueOf(rs.getString("order_status")), rs.getString("address"),
                rs.getString("contact_name"), rs.getString("quote_deliverables"));
    }
}
