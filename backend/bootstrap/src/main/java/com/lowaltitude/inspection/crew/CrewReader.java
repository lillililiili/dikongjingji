package com.lowaltitude.inspection.crew;

import static com.lowaltitude.inspection.crew.CrewModel.*;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
class CrewReader {
    private static final String FROM = """
             FROM demand_crew c
             JOIN demand d ON d.id=c.demand_id
             JOIN identity_organization org ON org.id=c.provider_id
             LEFT JOIN service_order o ON o.id=d.service_order_id
             LEFT JOIN demand_inspection_booking b ON b.demand_id=d.id
             LEFT JOIN inspection_reservation r ON r.id=b.reservation_id
             LEFT JOIN inspection_service_order i ON i.reservation_id=b.reservation_id
             LEFT JOIN service_order_flight_task f ON c.task_kind='FLIGHT' AND f.id=c.task_id AND f.order_id=o.id
             LEFT JOIN inspection_service_visit v ON c.task_kind='VISIT' AND v.id=c.task_id AND v.service_order_id=i.id
            """;

    private static final String EDITABLE = """
            (d.status IN ('QUOTED','CHOSEN') OR (d.status='OPEN' AND d.quote_deadline>now()))
               AND coalesce(o.status,'') NOT IN ('COMPLETED','CANCELLED','TERMINATED','DELIVERED')
               AND coalesce(i.status,'') NOT IN ('CANCELLED','ACCEPTED','DELIVERED')
               AND coalesce(r.status,'')<>'CANCELLED'
               AND (c.task_kind='DEMAND'
                   OR (f.status='ASSIGNED' AND f.pilot_id=c.pilot_id AND o.flight_eligible
                       AND o.status IN ('AWAITING_START','IN_SERVICE','REWORK'))
                   OR (v.status IN ('PENDING_SCHEDULE','SCHEDULED') AND v.pilot_id=c.pilot_id
                       AND i.pilot_dispatch_eligible AND i.status IN ('AWAITING_PAYMENT','ARRANGING','IN_PROGRESS')))
            """;

    private static final String SELECT = """
            SELECT c.*,org.organization_name,d.type,d.city_name,d.scope_text,d.status AS progress,
                   d.service_order_id,b.reservation_id,
                   CASE WHEN c.task_kind='FLIGHT' THEN f.title
                        WHEN c.task_kind='VISIT' THEN '第 '||v.visit_no||' 次巡检'
                        WHEN d.status='CHOSEN' THEN '后续未排期作业' ELSE '需求主飞手' END AS task_label,
                   (%s) AS editable
            """.formatted(EDITABLE);
    private static final String MEMBERS = """
            SELECT p.user_id,p.organization_id,p.license_type,u.display_name,cp.id AS profile,
                   cp.name,cp.bio,cp.skills,(%s) AS active
              FROM identity_provider_pilot p JOIN identity_user u ON u.id=p.user_id
              LEFT JOIN circle_profile cp ON cp.account_id=p.user_id AND cp.identity_kind='PILOT'
               AND cp.public_confirmed AND NOT cp.banned AND NOT EXISTS (
                    SELECT 1 FROM circle_edge e JOIN circle_profile me
                        ON me.account_id=:account AND me.identity_kind=:kind
                    WHERE e.kind='BLOCK' AND ((me.id=e.owner_id AND cp.id=e.target_id)
                                          OR (me.id=e.target_id AND cp.id=e.owner_id)))
            """.formatted(CrewEligibility.eligible("p.user_id","p.organization_id"));

    private final JdbcClient db;

    CrewReader(JdbcClient db) { this.db = db; }

    Page read(Actor actor, Query query, UUID changeId, int page, int size, boolean pending) {
        if (page < 1 || page > 10000 || size < 1 || size > 50) throw new IllegalArgumentException("page");
        String where = FROM + " WHERE " + actor.role().predicate(":scope");
        Map<String,Object> args = new HashMap<>();
        args.put("scope", actor.scope());
        String pendingClause = " AND (" + EDITABLE + ") AND " + switch (actor.role()) {
            case CUSTOMER -> "c.status='CHANGE'";
            case PROVIDER -> "c.status IN ('WAIT','REVIEW')";
            case PILOT -> "false";
        };
        int pendingCount = count(where + pendingClause, args);
        if (pending) where += pendingClause;
        if (query != null) {
            var targets = new HashMap<String, UUID>();
            targets.put("d.id", query.demandId());
            targets.put("o.id", query.orderId());
            targets.put("r.id", query.reservationId());
            targets.put("c.task_id", query.taskId());
            targets.values().removeIf(java.util.Objects::isNull);
            if (targets.size()!=1) throw new IllegalArgumentException("choose one source");
            var filter = targets.entrySet().iterator().next();
            where += " AND " + filter.getKey() + "=:target";
            args.put("target", filter.getValue());
        }
        if (changeId != null) {
            where += " AND c.id=:crew";
            args.put("crew", changeId);
        }
        int total = count(where, args);
        int offset = (page - 1)*size;
        String order = query == null ? "c.updated_at DESC,c.id" : "c.task_id IS NULL DESC,c.created_at,c.id";
        var rows = db.sql(SELECT+where+" ORDER BY "+order+" LIMIT :size OFFSET :offset")
                .params(args).param("size", size).param("offset", offset).query(CrewReader::row).list();
        boolean provider = actor.role()==Role.PROVIDER;
        Map<StaffKey, Member> staff = new HashMap<>();
        List<Member> choices = new ArrayList<>();
        Map<UUID,List<History>> events = new HashMap<>();
        if (!rows.isEmpty()) {
            var ids = new HashSet<UUID>();
            rows.forEach(row -> {
                ids.add(row.pilot());
                if (row.candidate()!=null) ids.add(row.candidate());
            });
            events = history(rows.stream().map(Row::id).toList());
            boolean includeChoices = provider && (query!=null || changeId!=null);
            var people = db.sql(MEMBERS + (includeChoices ? " WHERE p.organization_id=:org" : " WHERE p.user_id IN (:ids)")
                    + " ORDER BY u.display_name,p.user_id").param("account", actor.account()).param("kind",actor.role().name());
            if (includeChoices) people.param("org",actor.organization());
            else people.param("ids", ids);
            people.query((rs, n) -> {
                UUID user = rs.getObject("user_id",UUID.class);
                boolean active = rs.getBoolean("active");
                boolean visible = active && rs.getObject("profile")!=null;
                Member person = new Member(provider ? user : null, visible ? rs.getObject("profile",UUID.class) : null,
                        visible ? rs.getString("name") : active ? "本机构飞手" : "原飞手（不可用）",
                        provider ? rs.getString("display_name") : null, provider ? rs.getString("license_type") : null,
                        active, visible ? Arrays.asList((String[]) rs.getArray("skills").getArray()) : List.of(),
                        visible ? rs.getString("bio") : "");
                staff.put(new StaffKey(user,rs.getObject("organization_id",UUID.class)), person);
                if (includeChoices && active) choices.add(person);
                return user;
            }).list();
        }
        var items = new ArrayList<Arrangement>();
        for (Row row : rows) items.add(row.view(actor,staff,events.getOrDefault(row.id(), List.of())));
        return new Page(actor.role().name().toLowerCase(Locale.ROOT),items.isEmpty()?null:items.get(0),
                items,choices,page,size,total,offset+size<total,pendingCount);
    }

    private int count(String where, Map<String,Object> args) {
        return db.sql("SELECT count(*) " + where).params(args).query(Integer.class).single();
    }

    private Map<UUID,List<History>> history(List<UUID> ids) {
        var events = new HashMap<UUID,List<History>>();
        db.sql("""
                SELECT crew_id,text,created_at FROM demand_crew_event WHERE crew_id IN (:ids)
                ORDER BY crew_id,from_version DESC
                """).param("ids", ids).query((rs, i) -> {
            UUID id = rs.getObject("crew_id",UUID.class);
            events.computeIfAbsent(id, key -> new ArrayList<>())
                    .add(new History(rs.getString("text"),rs.getTimestamp("created_at").toInstant()));
            return id;
        }).list();
        return events;
    }

    private record StaffKey(UUID pilot, UUID org) {}

    private static Row row(ResultSet rs, int index) throws SQLException {
        return new Row(rs.getObject("id",UUID.class),rs.getObject("demand_id",UUID.class),
                rs.getObject("service_order_id",UUID.class),rs.getObject("reservation_id",UUID.class),
                rs.getObject("provider_id",UUID.class),rs.getObject("task_id",UUID.class),rs.getString("task_kind"),
                rs.getString("task_label"),rs.getString("status"),rs.getString("organization_name"),rs.getString("type"),
                rs.getString("city_name"),rs.getString("scope_text"),rs.getInt("requested"),rs.getString("team"),
                rs.getString("reason"),rs.getObject("pilot_id",UUID.class),rs.getObject("candidate_id",UUID.class),
                rs.getInt("version"),rs.getBoolean("editable"),rs.getString("progress"));
    }

    private record Row(UUID id, UUID demand, UUID order, UUID reservation, UUID org, UUID task, String kind,
                       String taskLabel, String status, String company, String type, String city, String scope,
                       int requested, String team, String reason, UUID pilot, UUID candidate, int version,
                       boolean editable, String progress) {
        private Arrangement view(Actor actor, Map<StaffKey,Member> staff, List<History> history) {
            boolean work = actor.role()==Role.PILOT;
            String label = !editable ? "已锁定" : switch (status) {
                case "WAIT" -> "待服务商确认";
                case "OK" -> "主飞手已确认";
                case "CHANGE" -> "待客户确认换人";
                default -> "需重新协商";
            };
            String name = switch (type) {
                case "INSPECTION" -> "无人机巡检";
                case "AERIAL" -> "无人机航拍";
                case "SURVEY" -> "无人机测绘";
                default -> throw new IllegalStateException("unsupported crew type");
            };
            Member current = staff.getOrDefault(new StaffKey(pilot,org), UNAVAILABLE);
            Member next = candidate==null ? null : staff.getOrDefault(new StaffKey(candidate,org),UNAVAILABLE);
            return new Arrangement(id,demand,work ? null : order,work ? null : reservation,task,kind,taskLabel,
                    status,label,company,name,city,work ? "" : scope,requested,team,reason,current,next,
                    history,version,editable,editable && work && status.equals("OK"),
                    editable && actor.role()==Role.CUSTOMER && status.equals("CHANGE"),!editable,progress);
        }
    }

    private static final Member UNAVAILABLE = new Member(null,null,"原飞手（不可用）",null,null,false,List.of(),"");
}
