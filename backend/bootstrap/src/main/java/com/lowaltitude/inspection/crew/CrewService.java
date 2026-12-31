package com.lowaltitude.inspection.crew;

import static com.lowaltitude.inspection.crew.CrewModel.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.util.HexFormat;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import com.lowaltitude.inspection.content.application.ContentNotFoundException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 先锁原需求或订单和对应任务，再锁该安排。主飞手、派工、变更记录与消息一起提交或回滚。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class CrewService {
    private static final Set<String> PROVIDER = Set.of("confirm","review","team","propose");
    private static final Pattern CONTACT = Pattern.compile(
            "1[3-9][0-9]{9}|(?:微信|加微|威信|微号|wechat|wx|vx|qq|电话|手机|联系方式)(?:账号|号码|号|是)?[:=]?[a-z0-9_]{2,}"
                    + "|https?://|www\\.|[\\w.+-]+@[\\w.-]+\\.\\w+", Pattern.CASE_INSENSITIVE);

    private final JdbcTemplate db;
    private final CrewTasks tasks;
    private final CrewNotifications notices;

    CrewService(JdbcTemplate db, CrewTasks tasks, CrewNotifications notices) {
        this.db=db;
        this.tasks=tasks;
        this.notices=notices;
    }

    private record Current(UUID demand, UUID provider, UUID task, String kind, UUID pilot, UUID candidate,
                           String state, String team, int requested, int version) {}

    private record Decision(String action, String state, UUID pilot, UUID candidate, String team, String reason,
                            String description) {}

    @Transactional
    public Change change(Actor actor, UUID key, Command cmd) {
        if (cmd==null || cmd.id()==null || cmd.action()==null || cmd.rev()<1 || key==null)
            throw new IllegalArgumentException("arrangement");
        boolean allowed = switch (actor.role()) {
            case PROVIDER -> PROVIDER.contains(cmd.action());
            case PILOT -> "unavailable".equals(cmd.action());
            case CUSTOMER -> "accept".equals(cmd.action()) || "reject".equals(cmd.action());
        };
        if (!allowed) throw Problem.STATE.failure();
        if ("propose".equals(cmd.action()) != (cmd.pilotId()!=null))
            throw new IllegalArgumentException("candidate");

        String digest = digest(actor,cmd);
        db.query("SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))", r -> {},
                actor.account().toString(),key.toString());
        var replay = db.query("""
                SELECT request_hash,action FROM demand_crew_event WHERE actor_id=? AND request_id=?
                """, (rs,i) -> {
            if (!digest.equals(rs.getString(1))) throw Problem.KEY_CONFLICT.failure();
            return new Change(cmd.id(),rs.getString(2).equals("expired"));
        },actor.account(),key);
        if (!replay.isEmpty()) return replay.get(0);

        Current first = current(actor,cmd.id(),false);
        if (!tasks.lock(first.demand(),first.task(),first.kind())) throw Problem.STATE.failure();
        Current c = current(actor,cmd.id(),true);
        if (c.version()!=cmd.rev()) throw Problem.CHANGED.failure();
        Decision next = decide(c,cmd);
        if (!next.pilot().equals(c.pilot()))
            tasks.replace(c.task(),c.kind(),c.pilot(),next.pilot(),actor.account(),key);
        int changed = db.update("""
                UPDATE demand_crew SET status=?,pilot_id=?,candidate_id=?,team=?,reason=?,
                    updated_at=clock_timestamp(),version=version+1 WHERE id=? AND version=?
                """,next.state(),next.pilot(),next.candidate(),next.team(),next.reason(),cmd.id(),cmd.rev());
        if (changed!=1) throw Problem.CHANGED.failure();
        UUID eventId = UUID.randomUUID();
        db.update("""
                INSERT INTO demand_crew_event(id,crew_id,actor_id,request_id,request_hash,action,from_version,
                                              previous_pilot_id,next_pilot_id,text)
                VALUES(?,?,?,?,?,?,?,?,?,?)
                """,eventId,cmd.id(),actor.account(),key,digest,next.action(),cmd.rev(),c.pilot(),
                next.candidate()==null ? next.pilot() : next.candidate(),next.description());
        notices.changed(eventId,c.demand(),next.action(),c.pilot(),next.pilot(),c.task()==null);
        return new Change(cmd.id(),next.action().equals("expired"));
    }

    private Current current(Actor actor,UUID id,boolean lock) {
        String sql = """
                SELECT c.* FROM demand_crew c JOIN demand d ON d.id=c.demand_id
                WHERE c.id=? AND %s %s
                """.formatted(actor.role().predicate("?"),lock ? "FOR UPDATE OF c" : "");
        return db.query(sql,(rs,i) -> new Current(rs.getObject("demand_id",UUID.class),
                rs.getObject("provider_id",UUID.class),rs.getObject("task_id",UUID.class),rs.getString("task_kind"),
                rs.getObject("pilot_id",UUID.class),rs.getObject("candidate_id",UUID.class),rs.getString("status"),
                rs.getString("team"),rs.getInt("requested"),rs.getInt("version")),id,actor.scope())
                .stream().findFirst().orElseThrow(ContentNotFoundException::new);
    }

    private boolean active(UUID pilot, UUID provider) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT "+CrewEligibility.eligible("?","?"),
                Boolean.class,pilot,provider));
    }

    private Decision decide(Current c,Command cmd) {
        String action=cmd.action();
        UUID pilot=c.pilot(),candidate=null;
        String status,reason="",team=c.team(),text;
        switch (action) {
            case "confirm", "team" -> {
                boolean confirm = action.equals("confirm");
                if (confirm ? !Set.of("WAIT","REVIEW").contains(c.state()) : !c.state().equals("OK"))
                    throw Problem.STATE.failure();
                if (!active(pilot,c.provider())) throw Problem.PILOT_INVALID.failure();
                team=cmd.team()==null ? c.team() : clean(cmd.team(),200);
                if ((c.requested()==1 && !team.isEmpty()) || (!confirm && c.team().equals(team)))
                    throw Problem.STATE.failure();
                status="OK";
                text=confirm ? "服务商已确认主飞手与档期" : "服务商已更新协作人员";
            }
            case "review", "unavailable" -> {
                boolean pilotRequest=action.equals("unavailable");
                if (!c.state().equals("OK") && (pilotRequest || !c.state().equals("WAIT")))
                    throw Problem.STATE.failure();
                reason=clean(cmd.reason(),pilotRequest ? 140 : 200);
                if (reason.isBlank() && pilotRequest) reason="飞手档期有变，请服务商协调";
                if (reason.isBlank()) throw new IllegalArgumentException("reason");
                status="REVIEW";
                text=pilotRequest ? "主飞手申请协调" : "服务商申请重新协调";
            }
            case "propose" -> {
                if (!Set.of("OK","REVIEW").contains(c.state())) throw Problem.STATE.failure();
                reason=clean(cmd.reason(),200);
                if (reason.isBlank()) throw new IllegalArgumentException("reason");
                candidate=cmd.pilotId();
                if (candidate.equals(pilot) || !active(candidate,c.provider())) throw Problem.PILOT_INVALID.failure();
                status="CHANGE";
                text="服务商已推荐同机构替代飞手，等待客户确认";
            }
            case "accept", "reject" -> {
                if (!c.state().equals("CHANGE") || c.candidate()==null) throw Problem.STATE.failure();
                if (action.equals("reject")) {
                    reason=clean(cmd.reason(),140);
                    if (reason.isBlank()) reason="请保留原主飞手，重新协调档期或推荐人选";
                    status="REVIEW";
                    text="客户拒绝本次换人，保留原主飞手";
                } else if (!active(c.candidate(),c.provider())) {
                    status="REVIEW";
                    action="expired";
                    text="候选飞手已失效，保留原主飞手";
                    reason="请服务商重新协调";
                } else {
                    status="OK";
                    pilot=c.candidate();
                    text="客户已同意更换主飞手";
                }
            }
            default -> throw new IllegalArgumentException("action");
        }
        return new Decision(action,status,pilot,candidate,team,reason,text+(reason.isEmpty() ? "" : "。"+reason));
    }

    private static String clean(String input,int max) {
        String value=Objects.toString(input,"").strip();
        if (value.length()>max || value.indexOf('\0')>=0) throw new IllegalArgumentException("text");
        String normal=Normalizer.normalize(value,Normalizer.Form.NFKC);
        if (CONTACT.matcher(normal).find() || CONTACT.matcher(normal.replaceAll("[\\s\\p{Z}\\p{Cf}._()·—-]+","")).find())
            throw Problem.CONTACT.failure();
        return value;
    }

    private static String digest(Actor actor, Command cmd) {
        try {
            var md=MessageDigest.getInstance("SHA-256");
            for (Object part : new Object[]{actor.role(),actor.scope(),cmd.id(),cmd.rev(),cmd.action(),cmd.pilotId(),
                    cmd.team(),cmd.reason()}) {
                byte[] bytes=Objects.toString(part,"").getBytes(StandardCharsets.UTF_8);
                md.update(java.nio.ByteBuffer.allocate(4).putInt(part==null ? -1 : bytes.length).array());
                md.update(bytes);
            }
            return HexFormat.of().formatHex(md.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
