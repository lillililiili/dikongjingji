package com.lowaltitude.inspection.activity.application.contest;

import static com.lowaltitude.inspection.activity.application.contest.ContestRules.*;
import static com.lowaltitude.inspection.activity.application.contest.ContestRules.Error.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import com.lowaltitude.inspection.ops.OpsActor;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.lowaltitude.inspection.notification.application.ContestNotices;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;


@Service
@ConditionalOnProperty(prefix="spring.datasource",name="url")
public class ContestRecords {
    private final JdbcTemplate db;
    private final ContestCatalog catalog;
    private final ContestAwards awards;
    private final ContestNotices messages;
    public ContestRecords(JdbcTemplate db,ContestCatalog catalog,ContestAwards awards,ContestNotices messages) {
        this.db=db;this.catalog=catalog;this.awards=awards;this.messages=messages;
    }
    static final Map<String,String> LABEL=Map.of("REVIEW","待审核","RETURNED","待补充","APPROVED","待签到",
            "CHECKED","已签到","PUBLISHED","已发布","CANCELLED","已取消");

    static String time(Timestamp date) {
        return date==null?"":ContestCatalog.TIME.format(date.toInstant());
    }
    static ArrayNode array(String json) {
        return (ArrayNode)parse("{\"items\":"+(json==null?"[]":json)+"}").get("items");
    }
    record Operation(UUID actor,UUID request,UUID activity,UUID entry,String action,int version,boolean ops) {
        static Operation from(UUID actor,String action,ObjectNode body,boolean ops) {
            return new Operation(actor,id(body,"requestId"),
                    body.path("activityId").asText("").isBlank()?null:id(body,"activityId"),
                    body.path("id").asText("").isBlank()?null:id(body,"id"),action,
                    body.hasNonNull("version")?integer(body.get("version"),0,Integer.MAX_VALUE):0,ops);
        }
    }

    UUID previous(Operation op) {
        db.queryForList("select pg_advisory_xact_lock(hashtextextended(?::text,0))",op.actor()+":"+op.request());
        var ids=db.query("""
            select entry_id,action,activity_id from activity_contest_log where actor_id=? and request_id=?
            """,(rs,i)->{
            STALE.check(op.action().equals(rs.getString(2))
                    && (op.activity()==null || op.activity().equals(rs.getObject(3,UUID.class)))
                    && (op.entry()==null || op.entry().equals(rs.getObject(1,UUID.class))));
            return rs.getObject(1,UUID.class);
        },op.actor(),op.request());
        return ids.isEmpty()?null:ids.getFirst();
    }

    void audit(Operation op,UUID activity,UUID entry,int version,ObjectNode detail) {
        db.update("""
           insert into activity_contest_log(actor_id,request_id,activity_id,entry_id,action,version,detail)
           values(?,?,?,?,?,?,?::jsonb)
           """,op.actor(),op.request(),activity,entry,op.action(),version,detail.toString());
    }
    void notice(UUID owner,UUID entry,int version,String state) {
        messages.send(owner,entry,version,state,"参赛报名"+LABEL.get(state));
    }

    private static final String ROWS="""
        select e.*,a.title,s.label,s.starts_at,
          (select jsonb_agg(c.card order by c.member_index) from activity_contest_certificate c
             where c.entry_id=e.id and c.revoked_at is null) certs,
          (select c.printing from activity_contest_certificate c where c.entry_id=e.id and c.revoked_at is null limit 1) printing
        from activity_contest_entry e join activity a on a.id=e.activity_id
        join activity_session s on e.session_id=s.id
        """;

    private static ObjectNode entry(ResultSet rs,boolean ops,boolean documents) throws SQLException {
        String status=rs.getString("status");
        var people=array(rs.getString("people"));
        String team=rs.getString("team");
        var out=JSON.createObjectNode().put("id",rs.getString("id")).put("activityId",rs.getString("activity_id"))
                .put("sessionId",rs.getString("session_id")).put("title",rs.getString("title"))
                .put("kind","team").put("team",team.isBlank()?people.path(0).path("name").asText():team)
                .put("status",LABEL.get(status)).put("version",rs.getInt("version"))
                .put("sessionLabel",rs.getString("label")).put("sessionDate",time(rs.getTimestamp("starts_at")).substring(0,10))
                .put("group",rs.getString("group_name")).put("region",rs.getString("region"))
                .put("created",time(rs.getTimestamp("created_at"))).put("updated",time(rs.getTimestamp("updated_at")))
                .put("reviewed",time(rs.getTimestamp("reviewed_at"))).put("attended",time(rs.getTimestamp("checked_at")))
                .put("published",time(rs.getTimestamp("published_at")));
        for(String key:List.of("reason","slot","court","score","award")) {
            if (rs.getString(key)!=null) out.put(key,rs.getString(key));
        }
        if(!ops && "APPROVED".equals(status))out.put("code",rs.getString("code"));
        out.set("members",people);
        out.set("present",array(rs.getString("present")));
        out.set("certs",array(documents?rs.getString("certs"):null));
        if(documents && rs.getString("printing")!=null)out.set("printing",parse(rs.getString("printing")));
        return out;
    }

    ObjectNode one(UUID id,UUID actor,boolean ops) {
        boolean allowed=!ops||awards.issuer(actor);
        var rows=db.query(ROWS+" where e.id=? and (? or e.account_id=?)",
                (rs,i)->entry(rs,ops,allowed),id,ops,actor);
        if(rows.isEmpty())return awards.one(id,actor,ops);
        return rows.getFirst();
    }

    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public ObjectNode desk(UUID actor,UUID activity,UUID entry,boolean ops) {
        ObjectNode result=JSON.createObjectNode();
        ArrayNode items=result.putArray("items");
        boolean allowed=!ops || awards.issuer(actor);
        if(entry!=null) {
            var item=one(entry,actor,ops);
            activity=id(item,"activityId");
            items.add(item);
        } else {
            var rows=db.query(ROWS+(ops?" where a.id=?":" where e.account_id=?")+" order by e.created_at desc,e.id",
                    (rs,i)->entry(rs,ops,allowed),ops?activity:actor);
            items.addAll(rows);
            if(allowed)items.addAll(awards.list(actor,activity,ops));
        }
        if(activity!=null) {
            ObjectNode event=catalog.read(activity,null,true);
            if(!ops){
                event.remove(List.of("canChoose","frozen"));
                event.put("issuer","");
                event.putArray("reports");
                event.putArray("pictures");
                event.put("background","").put("rules","").put("text","");
            }
            else event.put("canIssue",allowed);
            result.set("event",event);
        }
        return result;
    }

    @org.springframework.scheduling.annotation.Scheduled(fixedDelay=30000,initialDelay=15000)
    @Transactional
    public void expire() {
        // Always lock the session before its applications, in the same order as manual cancellation.
        var sessions=db.queryForList("""
            select s.id from activity_session s where s.enrollment_closes_at<=now() and exists(
              select 1 from activity_contest_entry e where e.session_id=s.id and e.status='RETURNED')
              order by s.id limit 50 for update skip locked
            """, UUID.class);
        for(UUID sid:sessions){
            var expired=db.query("""
                update activity_contest_entry set status='CANCELLED',version=version+1,updated_at=now(),
                  reason='补充资料已截止，名额已释放' where session_id=? and status='RETURNED'
                  returning id,account_id,version,seats,activity_id
                """,(r,i)->new Expired(r.getObject(1,UUID.class),r.getObject(2,UUID.class),
                    r.getInt(3),r.getInt(4),r.getObject(5,UUID.class)),sid);
            for(var row:expired) {
                release(sid,row.seats());
                audit(new Operation(row.owner(),UUID.randomUUID(),row.activity(),row.id(),"expire",row.version(),false),
                        row.activity(),row.id(),row.version(),JSON.createObjectNode().put("automatic",true));
                notice(row.owner(),row.id(),row.version(),"CANCELLED");
            }
        }
    }
    record Expired(UUID id,UUID owner,int version,int seats,UUID activity) {}
    void release(UUID session,int seats){
        STATE.check(db.update("""
            update activity_session set enrolled_count=enrolled_count-?,updated_at=now(),version=version+1
            where id=? and enrolled_count>=?
            """,seats,session,seats)==1);
    }
}
