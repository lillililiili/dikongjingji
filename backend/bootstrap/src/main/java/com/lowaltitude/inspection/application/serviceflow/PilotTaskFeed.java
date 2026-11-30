package com.lowaltitude.inspection.application.serviceflow;

import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** The handset pages both sources together. Apply ownership and status filters before the global limit. */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class PilotTaskFeed {
    private final JdbcTemplate db;
    private final PilotAccounts accounts;
    private final PilotTasks inspections;
    private final FlightTasks flights;

    PilotTaskFeed(JdbcTemplate db, PilotAccounts accounts, PilotTasks inspections, FlightTasks flights) {
        this.db = db;
        this.accounts = accounts;
        this.inspections = inspections;
        this.flights = flights;
    }

    @Transactional
    public PilotTasks.Page list(CurrentSubject actor, String scope, String status, int page, int size) {
        accounts.lockActive(actor);
        PilotTasks.checkPage(page, size);
        List<Object> args = new ArrayList<>();
        String inspectionWhere = PilotTasks.inspectionListFilter(actor, scope, status, args);
        String flightWhere = flightFilter(actor, scope, status, args);
        String inspectionsQuery = "SELECT i.*, 'INSPECTION' AS source, NULL::varchar AS service_type,"
                + " NULL::varchar AS order_status FROM (" + PilotTasks.COLUMNS + inspectionWhere + ") i";
        // The nullable inspection-only columns align the UNION; flight details are loaded on their own route.
        String flightsQuery = """
                SELECT f.id, f.order_id, NULL::integer, f.status, NULL::date, f.planned_start_at, f.version, f.pilot_id,
                    NULL::boolean, f.title, o.city_name, NULL::boolean, NULL::varchar[], NULL::boolean,
                    'PRO_SERVICE', o.type, o.status
                """ + flightWhere;
        args.add(size);
        args.add((page - 1) * size);
        // One snapshot for the count and the requested slice, even for a page past the last task.
        String sql = "WITH eligible AS NOT MATERIALIZED (" + inspectionsQuery + " UNION ALL " + flightsQuery + ") "
                + """
                  SELECT p.*, totals.total FROM (SELECT count(*) AS total FROM eligible) totals
                  LEFT JOIN (SELECT * FROM eligible ORDER BY planned_start_at NULLS LAST, id, source LIMIT ? OFFSET ?) p
                    ON true
                  ORDER BY p.planned_start_at NULLS LAST, p.id, p.source
                  """;
        return db.query(sql, rs -> {
            rs.next();
            long total = rs.getLong("total");
            List<PilotTasks.Task> items = new ArrayList<>();
            do {
                if (rs.getObject("id") != null) items.add(summary(rs, items.size()));
            } while (rs.next());
            return new PilotTasks.Page(items, total, page, size);
        }, args.toArray());
    }

    private static String flightFilter(CurrentSubject actor, String scope, String status, List<Object> args) {
        args.add(actor.organizationId());
        String where = """
                 FROM service_order_flight_task f JOIN service_order o ON o.id = f.order_id
                 WHERE o.provider_id = ? AND o.paid_at IS NOT NULL AND o.status NOT IN ('CANCELLED','TERMINATED')
                   AND o.type IN ('AERIAL','SURVEY')
                """;
        if ("HALL".equals(scope)) return where + " AND f.status='AVAILABLE'";
        args.add(actor.subjectId());
        where += " AND f.pilot_id=? AND f.status IN ('ASSIGNED','IN_PROGRESS','COMPLETED')";
        if (status == null || status.isBlank()) return where;
        args.add("PENDING".equals(status) ? "ASSIGNED" : status);
        return where + " AND f.status=?";
    }

    private PilotTasks.Task summary(ResultSet rs, int index) throws SQLException {
        if ("INSPECTION".equals(rs.getString("source"))) return inspections.summary(rs, index);
        return flights.summary(rs.getObject("id", UUID.class), rs.getObject("service_order_id", UUID.class),
                rs.getString("service_title_snapshot"), rs.getTimestamp("planned_start_at").toInstant(),
                rs.getString("status"), rs.getInt("version"), rs.getString("area_name"),
                rs.getString("service_type"), rs.getString("order_status"));
    }
}
