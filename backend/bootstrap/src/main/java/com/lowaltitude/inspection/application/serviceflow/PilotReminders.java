package com.lowaltitude.inspection.application.serviceflow;

import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** A withdrawn assignment remains in the pilot's inbox, but no longer leads to a private task. */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class PilotReminders {
    // Scope by the order's provider even when a recall has cleared the pilot assignment.
    private static final String INBOX = """
            recipient_id=? AND category='PILOT_TASK' AND target_type='PILOT_TASK' AND status='ACTIVE'
            AND ? = CASE WHEN left(event_code,12)='PRO_SERVICE_' THEN
                (SELECT so.provider_id FROM service_order_flight_task f JOIN service_order so ON so.id=f.order_id
                 WHERE f.id=notification_message.target_id)
            ELSE
                (SELECT o.provider_id FROM inspection_service_visit v JOIN inspection_service_order o ON o.id=v.service_order_id
                 WHERE v.id=notification_message.target_id)
            END
            """;

    private final JdbcTemplate db;
    private final PilotAccounts accounts;
    private final PilotCommands commands;

    PilotReminders(JdbcTemplate db, PilotAccounts accounts, PilotCommands commands) {
        this.db = db;
        this.accounts = accounts;
        this.commands = commands;
    }

    record Reminder(UUID id, String title, String body, Instant occurredAt, UUID visitId, String source,
                    String kind, boolean read) {}
    record Page(List<Reminder> items, long total, long unreadCount, int page, int pageSize) {}
    record Counts(long unreadCount) {}

    @Transactional
    public Counts counts(CurrentSubject actor) {
        accounts.lockActive(actor);
        return new Counts(db.queryForObject("SELECT count(*) FROM notification_message WHERE "
                + INBOX + " AND read_at IS NULL", Long.class, actor.subjectId(), actor.organizationId()));
    }

    @Transactional
    public Page list(CurrentSubject actor, boolean unreadOnly, int page, int size) {
        accounts.lockActive(actor);
        PilotTasks.checkPage(page, size);
        String filter = unreadOnly ? " WHERE read_at IS NULL " : "";
        // One snapshot for both totals and the visible slice. Resolve task links only after pagination.
        String sql = "WITH inbox AS NOT MATERIALIZED (SELECT * FROM notification_message WHERE " + INBOX + "), "
                + "visible AS NOT MATERIALIZED (SELECT * FROM inbox" + filter + ") "
                + """
                SELECT m.id,m.title,m.body,m.occurred_at,
                    CASE WHEN left(m.event_code,12)='PRO_SERVICE_' THEN
                      CASE WHEN EXISTS (
                        SELECT 1 FROM service_order_flight_task f JOIN service_order so ON so.id=f.order_id
                        WHERE f.id=m.target_id AND so.provider_id=? AND so.flight_eligible AND so.paid_at IS NOT NULL
                          AND f.pilot_id=m.recipient_id AND so.status NOT IN ('CANCELLED','TERMINATED')
                          AND f.status IN ('ASSIGNED','IN_PROGRESS','COMPLETED')
                      ) THEN m.target_id END
                    WHEN EXISTS (
                      SELECT 1 FROM inspection_service_visit v JOIN inspection_service_order o ON o.id=v.service_order_id
                      WHERE v.id=m.target_id AND v.pilot_id=m.recipient_id AND
                """ + PilotTasks.ELIGIBLE + """
                    ) THEN m.target_id END AS target_id,
                    CASE WHEN left(m.event_code,12)='PRO_SERVICE_' THEN 'PRO_SERVICE' ELSE 'INSPECTION' END AS source,
                    m.event_code,m.read_at IS NOT NULL AS is_read,totals.total,totals.unread
                FROM (SELECT (SELECT count(*) FROM visible) AS total,
                             (SELECT count(*) FROM inbox WHERE read_at IS NULL) AS unread) totals
                LEFT JOIN (SELECT * FROM visible ORDER BY occurred_at DESC,id DESC LIMIT ? OFFSET ?) m ON true
                ORDER BY m.occurred_at DESC,m.id DESC
                """;
        return db.query(sql, rs -> {
            rs.next();
            long total = rs.getLong("total");
            long unread = rs.getLong("unread");
            List<Reminder> items = new ArrayList<>();
            do {
                if (rs.getObject("id") == null) continue;
                items.add(new Reminder(rs.getObject("id", UUID.class), rs.getString("title"), rs.getString("body"),
                        rs.getTimestamp("occurred_at").toInstant(), rs.getObject("target_id", UUID.class),
                        rs.getString("source"), kind(rs.getString("event_code")), rs.getBoolean("is_read")));
            } while (rs.next());
            return new Page(items, total, unread, page, size);
        }, actor.subjectId(), actor.organizationId(), actor.organizationId(), actor.organizationId(),
                size, (page - 1) * size);
    }

    static String kind(String eventCode) {
        return switch (eventCode) {
            case "ASSIGNED", "PRO_SERVICE_ASSIGNED" -> "ASSIGNED";
            case "RECALLED", "PRO_SERVICE_RECALLED" -> "RECALLED";
            case "CANCELLED", "PRO_SERVICE_CANCELLED" -> "CANCELLED";
            case "RESCHEDULED", "PRO_SERVICE_RESCHEDULED" -> "RESCHEDULED";
            default -> "SYSTEM";
        };
    }

    @Transactional
    public void markRead(CurrentSubject actor, UUID id, UUID key) {
        accounts.lockActive(actor);
        boolean all = id == null;
        // Replaying read-all must never mark messages which arrived after the first commit.
        if (commands.prior(actor, key, all ? actor.subjectId() : id, all ? "read-all" : "read", id) != null) return;
        String write = "UPDATE notification_message SET read_at=now(),updated_at=now(),version=version+1 WHERE "
                + INBOX + " AND read_at IS NULL ";
        if (all) {
            db.update(write, actor.subjectId(), actor.organizationId());
        } else if (db.update(write + "AND id=?", actor.subjectId(), actor.organizationId(), id) == 0
                && !Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM notification_message WHERE "
                        + INBOX + "AND id=?)", Boolean.class, actor.subjectId(), actor.organizationId(), id))) {
            throw new PlanResourceNotFoundException();
        }
    }
}
