package com.lowaltitude.inspection.application.serviceflow;

import com.lowaltitude.inspection.application.reservation.AesGcmSensitiveDataCipher;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

@Service
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class PilotTasks {
    private static final String FROM =
            """
             FROM inspection_service_visit v JOIN inspection_service_order o ON o.id=v.service_order_id
             JOIN inspection_reservation r ON r.id=o.reservation_id LEFT JOIN platform_city c ON c.city_code=r.city_code
             """;
    static final String UAV_CAPABLE =
            """
             NOT (EXISTS (SELECT 1 FROM inspection_service_method m WHERE m.service_id=r.service_id AND m.method_code='ROBOT')
                  AND NOT EXISTS (SELECT 1 FROM inspection_service_method m WHERE m.service_id=r.service_id AND m.method_code='UAV'))
            """;
    // Order status alone does not establish receipt of the down payment; ground-robot-only services do not dispatch pilots.
    private static final String ELIGIBLE =
            """
             o.provider_id=? AND o.status NOT IN ('AWAITING_PAYMENT','CANCELLED') AND EXISTS
                (SELECT 1 FROM inspection_order_payment_node n WHERE n.service_order_id=o.id
                 AND n.node_type='DOWN_PAYMENT' AND n.paid_at IS NOT NULL AND n.refund_id IS NULL)
             AND """
                    + UAV_CAPABLE;
    private static final String AVAILABLE =
            " v.pilot_id IS NULL AND v.status='SCHEDULED' AND v.planned_start_at IS NOT NULL ";
    private static final String FINISHED =
            """
             (v.status IN ('DELIVERED','ACCEPTED','REWORK') OR EXISTS
               (SELECT 1 FROM inspection_order_progress e WHERE e.visit_id=v.id AND e.event_code='SERVICE_COMPLETED'))
             """;
    static final String COLUMNS =
            """
             SELECT v.id,v.service_order_id,v.visit_no,v.status,v.planned_date,v.planned_start_at,v.version,v.pilot_id,
                    v.pilot_schedule_changed,r.service_title_snapshot,coalesce(c.city_name,r.city_code) area_name,
                    """
                    + FINISHED
                    + """
                     finished,
                    ARRAY(SELECT item_name_snapshot FROM inspection_reservation_item i WHERE i.reservation_id=r.id
                          ORDER BY display_order,id) items,
                    NOT EXISTS (SELECT 1 FROM inspection_service_visit earlier WHERE earlier.service_order_id=o.id
                          AND earlier.visit_no=v.visit_no-1 AND NOT EXISTS (SELECT 1 FROM inspection_order_progress e
                              WHERE e.visit_id=earlier.id AND e.event_code='SERVICE_COMPLETED')) predecessor_done
             """;
    private final JdbcTemplate db;
    private final PilotAccounts accounts;
    private final PilotCommands commands;
    private final OrderApplicationService orders;
    private final AesGcmSensitiveDataCipher cipher;
    private final Clock clock;

    PilotTasks(
            JdbcTemplate db,
            PilotAccounts accounts,
            PilotCommands commands,
            OrderApplicationService orders,
            Clock identityClock,
            @Value("${INSPECTION_DATA_ENCRYPTION_BASE64_KEY}") String key) {
        this.db = db;
        this.accounts = accounts;
        this.commands = commands;
        this.orders = orders;
        clock = identityClock;
        cipher = new AesGcmSensitiveDataCipher(key);
    }

    record Page(List<Task> items, long total, int page, int pageSize) {}

    record Task(
            UUID visitId,
            UUID orderId,
            String serviceName,
            int visitNo,
            LocalDate plannedDate,
            Instant plannedStartAt,
            String areaName,
            List<String> inspectionItems,
            List<String> deliverables,
            String status,
            int version,
            boolean canRelease,
            boolean canStart,
            String siteAddress,
            String contactName,
            String contactMobileMasked,
            List<Event> progress,
            String deviceName,
            String source,
            String serviceType,
            String orderStatus) {}

    record Event(String eventCode, String message, Instant occurredAt) {}

    record Binding(UUID visitId, UUID pilotId, String pilotName, boolean certified, int version) {}

    record Reminder(UUID id, String title, String body, Instant occurredAt, UUID visitId, String source) {}

    record Progress(OrderProgressCode eventCode, String message, String deviceName) {}

    record Row(
            UUID id,
            UUID order,
            int no,
            String visitStatus,
            LocalDate plannedDate,
            Instant start,
            int version,
            UUID pilot,
            boolean changed,
            String title,
            String city,
            List<String> items,
            boolean finished,
            boolean predecessorDone) {}

    record PrivateDetail(
            String address,
            String contact,
            String mobile,
            List<String> deliverables,
            String device) {}

    @Transactional
    public Page list(CurrentSubject actor, String scope, String status, int page, int size) {
        accounts.lockActive(actor);
        checkPage(page, size);
        List<Object> args = new java.util.ArrayList<>();
        String where = inspectionListFilter(actor, scope, status, args);
        long total = db.queryForObject("SELECT count(*) " + where, Long.class, args.toArray());
        args.add(size);
        args.add((page - 1) * size);
        List<Task> items = db.query(COLUMNS + where + " ORDER BY v.planned_start_at NULLS LAST,v.id LIMIT ? OFFSET ?",
                this::summary, args.toArray());
        return new Page(items, total, page, size);
    }

    static void checkPage(int page, int size) {
        if (page < 1 || page > 100000 || size < 1 || size > 100) throw new PlanValidationException();
    }

    Task summary(ResultSet rs, int index) throws SQLException {
        return task(row(rs), null, List.of());
    }

    static String inspectionListFilter(CurrentSubject actor, String scope, String status, List<Object> args) {
        String where = FROM + " WHERE " + ELIGIBLE;
        args.add(actor.organizationId());
        if ("HALL".equals(scope)) {
            if (status != null && !status.isBlank()) throw new PlanValidationException();
            where += " AND " + AVAILABLE;
        } else if ("MINE".equals(scope)) {
            where += " AND v.pilot_id=?";
            args.add(actor.subjectId());
            if (status != null && !status.isBlank())
                where +=
                        switch (status) {
                            case "PENDING" -> " AND v.status IN ('PENDING_SCHEDULE','SCHEDULED')";
                            case "IN_PROGRESS" -> " AND v.status='IN_PROGRESS' AND NOT " + FINISHED;
                            case "COMPLETED" -> " AND " + FINISHED;
                            default -> throw new PlanValidationException();
                        };
        } else throw new PlanValidationException();
        return where;
    }

    @Transactional
    public Task detail(CurrentSubject actor, UUID id) {
        accounts.lockActive(actor);
        Row row = forRead(actor, id);
        if (row.pilot() == null) return task(row, null, List.of());
        PrivateDetail detail =
                db
                        .query(
                                """
                SELECT r.address_ciphertext,r.contact_name_ciphertext,r.contact_mobile_ciphertext,
                    ARRAY(SELECT deliverable_name FROM inspection_plan_deliverable d WHERE d.plan_id=o.plan_id
                        ORDER BY display_order,id) deliverables,
                    coalesce(v.pilot_device_name,(SELECT display_name_snapshot FROM inspection_order_assignment a
                        WHERE a.service_order_id=o.id AND a.assignment_type='DEVICE' ORDER BY assigned_at,id LIMIT 1)) device
                """
                                        + FROM
                                        + " WHERE v.id=? AND v.pilot_id=? AND o.provider_id=?",
                                (rs, n) ->
                                        new PrivateDetail(
                                                decrypted(rs, 1),
                                                decrypted(rs, 2),
                                                mask(decrypted(rs, 3)),
                                                strings(rs, "deliverables"),
                                                rs.getString("device")),
                                id,
                                actor.subjectId(),
                                actor.organizationId())
                        .stream()
                        .findFirst()
                        .orElseThrow(PlanResourceNotFoundException::new);
        List<Event> events =
                db.query(
                        """
                SELECT event_code,message,occurred_at FROM inspection_order_progress WHERE visit_id=? ORDER BY occurred_at,id
                """,
                        (rs, n) ->
                                new Event(
                                        rs.getString(1),
                                        rs.getString(2),
                                        rs.getTimestamp(3).toInstant()),
                        id);
        return task(row, detail, events);
    }

    @Transactional
    public String contact(CurrentSubject actor, UUID id, String requestId) {
        accounts.lockActive(actor);
        Row row = lockVisit(actor, id, null);
        if (!actor.subjectId().equals(row.pilot())) throw new PlanResourceNotFoundException();
        String mobile =
                db.query(
                                "SELECT r.contact_mobile_ciphertext " + FROM + " WHERE v.id=?",
                                (rs, n) -> decrypted(rs, 1),
                                id)
                        .getFirst();
        history(id, row.pilot(), actor.subjectId(), "CONTACT", requestId);
        return mobile;
    }

    @Transactional
    public void claim(
            CurrentSubject actor,
            UUID id,
            UUID key,
            int version,
            boolean release,
            String requestId) {
        accounts.lockActive(actor);
        Row row = lockVisit(actor, id, null);
        String action = release ? "RELEASE" : "CLAIM";
        if (commands.prior(actor, key, id, action, id, version) != null) return;
        if (release && !actor.subjectId().equals(row.pilot()))
            throw new PlanResourceNotFoundException();
        if (!release && row.pilot() != null) throw PilotProblem.conflict("这项任务已经被接走，请刷新大厅");
        if (row.version() != version) throw new PlanVersionConflictException();
        if (release && !canRelease(row)) throw PilotProblem.conflict("当前不能自行放弃，请联系服务商操作员");
        if (!release && !row.visitStatus().equals("SCHEDULED"))
            throw new VisitStateInvalidException();
        bind(row, release ? null : actor.subjectId(), actor, action, requestId);
    }

    @Transactional
    public Binding assign(
            CurrentSubject actor,
            UUID order,
            UUID id,
            UUID target,
            UUID key,
            int version,
            String requestId) {
        commands.manage(actor);
        if (!uavCapableOrder(actor, order)) {
            throw PilotProblem.conflict("地面机器人巡检单无需指派无人机飞手");
        }
        if (target != null) accounts.active(actor.organizationId(), target);
        Row row = lockVisit(actor, id, order);
        String op = target == null ? "RECALL" : "ASSIGN";
        if (commands.prior(actor, key, id, op, id, target, version) == null) {
            if (row.version() != version) throw new PlanVersionConflictException();
            if (target != null && !"SCHEDULED".equals(row.visitStatus())
                    || target == null && !pending(row)) throw new VisitStateInvalidException();
            if (target == null && row.pilot() == null) throw PilotProblem.conflict("这项任务目前还没有接单飞手");
            if (target != null && row.pilot() != null && !target.equals(row.pilot()))
                throw PilotProblem.conflict("请先收回现有任务，再指定新的飞手");
            if (target == null || !target.equals(row.pilot()))
                bind(row, target, actor, op, requestId);
        }
        return bindings(actor, order).stream()
                .filter(b -> id.equals(b.visitId()))
                .findFirst()
                .orElseThrow(PlanResourceNotFoundException::new);
    }

    private boolean uavCapableOrder(CurrentSubject actor, UUID order) {
        return db.query(
                        "SELECT "
                                + UAV_CAPABLE
                                + " FROM inspection_service_order o JOIN inspection_reservation r ON r.id=o.reservation_id"
                                + " WHERE o.id=? AND o.provider_id=?",
                        (rs, n) -> rs.getBoolean(1),
                        order,
                        actor.organizationId())
                .stream()
                .findFirst()
                .orElseThrow(PlanResourceNotFoundException::new);
    }

    private void bind(Row row, UUID target, CurrentSubject actor, String op, String requestId) {
        db.update(
                """
                UPDATE inspection_service_visit SET pilot_id=?,pilot_source=?,pilot_assigned_at=?,
                    pilot_schedule_changed=false,version=version+1,updated_by=?,updated_at=now() WHERE id=?
                """,
                target,
                target == null ? null : op,
                target == null ? null : java.sql.Timestamp.from(clock.instant()),
                actor.subjectId(),
                row.id());
        history(row.id(), target == null ? row.pilot() : target, actor.subjectId(), op, requestId);
    }

    List<Binding> bindings(CurrentSubject actor, UUID order) {
        commands.manage(actor);
        if (!uavCapableOrder(actor, order)) return List.of();
        return db.query(
                """
                SELECT v.id,v.pilot_id,u.display_name,
                   coalesce(p.license_valid_until >= (now() AT TIME ZONE 'Asia/Shanghai')::date,false) certified,v.version
                FROM inspection_service_visit v LEFT JOIN identity_provider_pilot p ON p.user_id=v.pilot_id
                LEFT JOIN identity_user u ON u.id=v.pilot_id WHERE v.service_order_id=? ORDER BY v.visit_no
                """,
                (rs, n) ->
                        new Binding(
                                rs.getObject(1, UUID.class),
                                rs.getObject(2, UUID.class),
                                rs.getString(3),
                                rs.getBoolean(4),
                                rs.getInt(5)),
                order);
    }

    @Transactional
    public void progress(
            CurrentSubject actor,
            UUID id,
            UUID key,
            int version,
            Progress input,
            String requestId) {
        accounts.lockActive(actor);
        Row row = lockVisit(actor, id, null);
        if (!actor.subjectId().equals(row.pilot())) throw new PlanResourceNotFoundException();
        if (input == null
                || input.eventCode() == null
                || input.eventCode() == OrderProgressCode.ARRANGEMENT_READY
                || input.message() == null
                || input.message().isBlank()
                || input.message().length() > 500) throw new PlanValidationException();
        if (commands.prior(actor, key, id, "PROGRESS", id, version, input) != null) return;
        if (row.version() != version) throw new PlanVersionConflictException();
        if (input.eventCode() == OrderProgressCode.SERVICE_STARTED) {
            if (input.deviceName() == null
                    || input.deviceName().isBlank()
                    || input.deviceName().trim().length() > 120)
                throw new PlanValidationException();
            db.update(
                    "UPDATE inspection_service_visit SET pilot_device_name=? WHERE id=?",
                    input.deviceName().trim(),
                    id);
        }
        orders.recordProgress(
                actor,
                row.order(),
                id,
                key,
                version,
                new AppendProgressCommand(input.eventCode(), clock.instant(), input.message()),
                requestId);
    }

    @Transactional
    public List<Reminder> reminders(CurrentSubject actor) {
        accounts.lockActive(actor);
        return db.query(
                """
                SELECT m.id,m.title,m.body,m.occurred_at,CASE WHEN left(m.event_code,12)='PRO_SERVICE_' THEN
                  CASE WHEN EXISTS (SELECT 1 FROM service_order_flight_task f JOIN service_order so ON so.id=f.order_id
                      WHERE f.id=m.target_id AND so.provider_id=? AND f.pilot_id=m.recipient_id
                        AND so.status NOT IN ('CANCELLED','TERMINATED') AND f.status<>'CANCELLED') THEN m.target_id END
                  WHEN EXISTS (
                    SELECT 1 FROM inspection_service_visit v JOIN inspection_service_order o ON o.id=v.service_order_id
                    WHERE v.id=m.target_id AND v.pilot_id=m.recipient_id AND
                """ + ELIGIBLE + """
                    ) THEN m.target_id END target_id,
                    CASE WHEN left(m.event_code,12)='PRO_SERVICE_' THEN 'PRO_SERVICE' ELSE 'INSPECTION' END source
                    FROM notification_message m WHERE m.recipient_id=?
                      AND m.category='PILOT_TASK' AND m.status='ACTIVE' ORDER BY m.occurred_at DESC,m.id DESC LIMIT 100
                """,
                (rs, n) ->
                        new Reminder(
                                rs.getObject(1, UUID.class),
                                rs.getString(2),
                                rs.getString(3),
                                rs.getTimestamp(4).toInstant(),
                                rs.getObject(5, UUID.class),rs.getString(6)),
                actor.organizationId(),
                actor.organizationId(),
                actor.subjectId());
    }

    private Row forRead(CurrentSubject actor, UUID id) {
        return db
                .query(
                        COLUMNS
                                + FROM
                                + " WHERE "
                                + ELIGIBLE
                                + " AND v.id=? AND (v.pilot_id=? OR ("
                                + AVAILABLE
                                + "))",
                        (rs, n) -> row(rs),
                        actor.organizationId(),
                        id,
                        actor.subjectId())
                .stream()
                .findFirst()
                .orElseThrow(PlanResourceNotFoundException::new);
    }

    private Row lockVisit(CurrentSubject actor, UUID id, UUID expectedOrder) {
        // Keep the same lock order as the existing scheduling and delivery commands.
        UUID order =
                db
                        .query(
                                """
                SELECT o.id FROM inspection_service_order o JOIN inspection_service_visit v ON v.service_order_id=o.id
                WHERE v.id=? AND o.provider_id=? FOR UPDATE OF o
                """,
                                (rs, n) -> rs.getObject(1, UUID.class),
                                id,
                                actor.organizationId())
                        .stream()
                        .findFirst()
                        .orElseThrow(PlanResourceNotFoundException::new);
        if (expectedOrder != null && !order.equals(expectedOrder))
            throw new PlanResourceNotFoundException();
        return db
                .query(
                        COLUMNS + FROM + " WHERE " + ELIGIBLE + " AND v.id=? FOR UPDATE OF v",
                        (rs, n) -> row(rs),
                        actor.organizationId(),
                        id)
                .stream()
                .findFirst()
                .orElseThrow(PlanResourceNotFoundException::new);
    }

    private void history(UUID visit, UUID pilot, UUID actor, String op, String requestId) {
        db.update(
                "INSERT INTO inspection_pilot_history(visit_id,pilot_id,actor_id,action,request_id) VALUES(?,?,?,?,?)",
                visit,
                pilot,
                actor,
                op,
                requestId);
    }

    private Row row(ResultSet r) throws SQLException {
        var start = r.getTimestamp("planned_start_at");
        return new Row(
                r.getObject("id", UUID.class),
                r.getObject("service_order_id", UUID.class),
                r.getInt("visit_no"),
                r.getString("status"),
                r.getObject("planned_date", LocalDate.class),
                start == null ? null : start.toInstant(),
                r.getInt("version"),
                r.getObject("pilot_id", UUID.class),
                r.getBoolean("pilot_schedule_changed"),
                r.getString("service_title_snapshot"),
                r.getString("area_name"),
                strings(r, "items"),
                r.getBoolean("finished"),
                r.getBoolean("predecessor_done"));
    }

    private Task task(Row r, PrivateDetail detail, List<Event> events) {
        String state =
                r.pilot() == null
                        ? "AVAILABLE"
                        : r.finished() ? "COMPLETED" : pending(r) ? "PENDING" : "IN_PROGRESS";
        return new Task(
                r.id(),
                r.order(),
                r.title(),
                r.no(),
                r.plannedDate(),
                r.start(),
                r.city(),
                r.items(),
                detail == null ? List.of() : detail.deliverables(),
                state,
                r.version(),
                r.pilot() != null && canRelease(r),
                r.pilot() != null && r.predecessorDone() && "SCHEDULED".equals(r.visitStatus()),
                detail == null ? null : detail.address(),
                detail == null ? null : detail.contact(),
                detail == null ? null : detail.mobile(),
                events,
                detail == null ? null : detail.device(), "INSPECTION", null, null);
    }

    private String decrypted(ResultSet rs, int col) throws SQLException {
        return cipher.decrypt(new String(rs.getBytes(col), StandardCharsets.UTF_8));
    }

    private boolean canRelease(Row r) {
        return pending(r)
                && (r.changed()
                        || r.start() != null
                                && clock.instant().isBefore(r.start().minus(Duration.ofHours(2))));
    }

    private static boolean pending(Row r) {
        return r.visitStatus().equals("PENDING_SCHEDULE") || r.visitStatus().equals("SCHEDULED");
    }

    private static List<String> strings(ResultSet rs, String column) throws SQLException {
        return Arrays.asList((String[]) rs.getArray(column).getArray());
    }

    private static String mask(String number) {
        return number != null && number.length() == 11
                ? number.substring(0, 3) + "****" + number.substring(7)
                : null;
    }
}
