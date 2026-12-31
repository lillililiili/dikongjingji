package com.lowaltitude.inspection.crew;

import java.util.Objects;
import java.util.UUID;

import com.lowaltitude.inspection.application.serviceflow.VisitCrew;
import com.lowaltitude.inspection.demand.application.DemandException;
import com.lowaltitude.inspection.demand.application.DemandPorts;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** 与需求、派工、进度共用原事务。业务行在前，安排在后。关掉新邀请也不能释放已有的指定任务。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class CrewTasks implements VisitCrew, DemandPorts.Crew {
    private final JdbcTemplate db;
    private static final String VALID = CrewEligibility.eligible("c.pilot_id", "c.provider_id");
    private static final String FLIGHT_ORDER = "o.status IN ('AWAITING_START','IN_SERVICE','REWORK') AND o.flight_eligible";
    private static final String VISIT_ORDER = "o.status IN ('AWAITING_PAYMENT','ARRANGING','IN_PROGRESS') AND o.pilot_dispatch_eligible";

    public CrewTasks(JdbcTemplate db) {
        this.db = db;
    }

    private static DemandException changed() {
        return new DemandException(DemandException.Error.STATE_INVALID);
    }

    private record Root(UUID demand, UUID provider, UUID pilot, int requested, String team, boolean ready) {}

    private Root root(String source, UUID id) {
        if (id == null) return null;
        return db.query("""
                SELECT c.demand_id,c.provider_id,c.pilot_id,c.requested,c.team,c.status='OK' AND (%s)
                FROM demand_crew c WHERE c.task_id IS NULL AND c.demand_id=(%s) FOR UPDATE OF c
                """.formatted(VALID, source), (r, i) -> new Root(r.getObject(1, UUID.class), r.getObject(2, UUID.class),
                r.getObject(3, UUID.class), r.getInt(4), r.getString(5), r.getBoolean(6)), id)
                .stream().findFirst().orElse(null);
    }

    @Override
    public void requireConfirmed(UUID demandId, UUID providerId) {
        Root root = root("SELECT ?::uuid", demandId);
        if (root != null && (!root.ready || !root.provider.equals(providerId))) throw changed();
    }

    /** 在服务商发布飞行任务的同一事务内记录任务级安排。普通订单沿用传入的飞手。 */
    public UUID assignFlight(UUID orderId, UUID taskId, UUID requestedPilot) {
        Root source = root("SELECT demand_id FROM service_order WHERE id=?", orderId);
        if (source == null) return requestedPilot;
        if (requestedPilot != null && !requestedPilot.equals(source.pilot)) throw changed();
        bind(source, taskId, "FLIGHT");
        return source.pilot;
    }

    @Override
    public void assignVisit(UUID orderId, UUID visitId, UUID actorId) {
        Root source = root("""
                SELECT b.demand_id FROM inspection_service_order o
                JOIN demand_inspection_booking b ON b.reservation_id=o.reservation_id
                WHERE o.id=? AND o.provider_id=b.provider_id AND o.pilot_dispatch_eligible
                """, orderId);
        if (source == null) return;
        bind(source, visitId, "VISIT");
        if (db.update("""
                UPDATE inspection_service_visit SET pilot_id=?,pilot_source='ASSIGN',pilot_assigned_at=now()
                WHERE id=? AND service_order_id=? AND pilot_id IS NULL
                """, source.pilot, visitId, orderId) != 1) throw changed();
        history(visitId, source.pilot, actorId, visitId);
    }

    private void bind(Root source, UUID taskId, String kind) {
        if (!source.ready) throw changed();
        db.update("""
                INSERT INTO demand_crew(demand_id,provider_id,pilot_id,task_kind,task_id,status,requested,team)
                VALUES(?,?,?,?,?,'OK',?,?)
                """, source.demand, source.provider, source.pilot, kind, taskId, source.requested, source.team);
    }

    public record Guard(boolean assigned, boolean ready) {}
    private static final Guard ORDINARY = new Guard(false, true);

    public Guard guard(UUID taskId) {
        return db.query("SELECT c.status='OK' AND (" + VALID + ") FROM demand_crew c WHERE task_id=?",
                (r, i) -> new Guard(true, r.getBoolean(1)), taskId).stream().findFirst().orElse(ORDINARY);
    }

    @Override
    public void requireStart(UUID taskId) {
        if (!guard(taskId).ready) throw changed();
    }

    /** 对方先提交的开工、取消或交付一经生效，本次协调即不可继续。 */
    public boolean lock(UUID demandId, UUID taskId, String kind) {
        if ("DEMAND".equals(kind) && taskId == null) {
            if (!allowed("""
                    SELECT (status='CHOSEN' OR (status='OPEN' AND quote_deadline>now()) OR status='QUOTED')
                    FROM demand WHERE id=? FOR UPDATE
                    """, demandId)) return false;
            return !allowed("""
                    SELECT status IN ('COMPLETED','CANCELLED','TERMINATED','DELIVERED')
                    FROM service_order WHERE demand_id=? FOR UPDATE
                    """, demandId) && !allowed("""
                    SELECT r.status='CANCELLED' FROM inspection_reservation r
                    JOIN demand_inspection_booking b ON b.reservation_id=r.id WHERE b.demand_id=? FOR UPDATE OF r
                    """, demandId) && !allowed("""
                    SELECT o.status IN ('CANCELLED','ACCEPTED','DELIVERED')
                    FROM demand_inspection_booking b JOIN inspection_service_order o ON o.reservation_id=b.reservation_id
                    WHERE b.demand_id=? FOR UPDATE OF o
                    """, demandId);
        }
        if (taskId == null) return false;
        return switch (kind) {
            case "FLIGHT" -> allowed("SELECT " + FLIGHT_ORDER + """
                     FROM service_order o JOIN service_order_flight_task t ON t.order_id=o.id
                     WHERE o.demand_id=? AND t.id=? FOR UPDATE OF o
                    """, demandId, taskId)
                    && allowed("SELECT status='ASSIGNED' FROM service_order_flight_task WHERE id=? FOR UPDATE", taskId);
            case "VISIT" -> allowed("SELECT " + VISIT_ORDER + """
                     FROM inspection_service_order o JOIN demand_inspection_booking b ON b.reservation_id=o.reservation_id
                     JOIN inspection_service_visit v ON v.service_order_id=o.id
                     WHERE b.demand_id=? AND v.id=? FOR UPDATE OF o
                    """, demandId, taskId)
                    && allowed("SELECT status IN ('PENDING_SCHEDULE','SCHEDULED') FROM inspection_service_visit WHERE id=? FOR UPDATE", taskId);
            default -> false;
        };
    }

    private boolean allowed(String sql, Object... ids) {
        return db.query(sql, (r, i) -> r.getBoolean(1), ids).stream().findFirst().orElse(false);
    }

    public void replace(UUID taskId, String kind, UUID oldPilot, UUID next, UUID actorId, UUID requestId) {
        if ("DEMAND".equals(kind) && taskId == null) return;
        if (Objects.equals(oldPilot, next) || next == null) throw changed();
        if ("VISIT".equals(kind)) {
            if (db.update("""
                    UPDATE inspection_service_visit SET pilot_id=?,pilot_source='ASSIGN',pilot_assigned_at=now(),
                         pilot_schedule_changed=false,version=version+1,updated_by=?,updated_at=now()
                    WHERE id=? AND pilot_id=? AND status IN ('PENDING_SCHEDULE','SCHEDULED')
                    """, next, actorId, taskId, oldPilot) != 1) throw changed();
            history(taskId, next, actorId, requestId);
        } else if ("FLIGHT".equals(kind)) {
            if (db.update("""
                    UPDATE service_order_flight_task SET pilot_id=?,version=version+1
                    WHERE id=? AND pilot_id=? AND status='ASSIGNED'
                    """, next, taskId, oldPilot) != 1) throw changed();
            db.update("""
                    INSERT INTO service_order_flight_event(task_id,actor_id,pilot_id,event_code,message)
                    VALUES(?,?,?,'RECALLED','客户已确认更换本次作业的主飞手'),
                          (?,?,?,'ASSIGNED','客户已确认本次作业的替代飞手')
                    """, taskId, actorId, oldPilot, taskId, actorId, next);
        } else throw changed();
    }

    private void history(UUID visit, UUID pilot, UUID actor, UUID request) {
        db.update("""
                INSERT INTO inspection_pilot_history(visit_id,pilot_id,actor_id,action,request_id)
                VALUES(?,?,?,'ASSIGN',?)
                """, visit, pilot, actor, request.toString());
    }
}
