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
import com.lowaltitude.inspection.activity.application.contest.ContestRecords.Operation;
import java.security.SecureRandom;

@Service
@ConditionalOnProperty(prefix="spring.datasource",name="url")
public class ContestActions {
    private static final SecureRandom RANDOM=new SecureRandom();
    private final JdbcTemplate db;
    private final ContestCatalog catalog;
    private final ContestRecords records;
    private final ContestAwards awards;

    public ContestActions(JdbcTemplate db,ContestCatalog catalog,ContestRecords records,ContestAwards awards) {
        this.db=db;this.catalog=catalog;this.records=records;this.awards=awards;
    }

    private record Session(UUID id,boolean booking,boolean beforeClose,boolean beforeStart,boolean atGate,String slot,String date){}
    private Session session(UUID activity,UUID id) {
        var rows=db.query("""
            select s.id, s.status='ACTIVE' and s.sale_status='ON_SALE' and s.enrollment_closes_at>now() booking,
                   s.enrollment_closes_at>now() before_close,s.starts_at>now() before_start,
                   s.status='ACTIVE' and now()>=coalesce(s.check_in_opens_at,s.starts_at-interval '30 minutes')
                   and now()<coalesce(s.ends_at,s.starts_at+interval '30 minutes') at_gate,
                   coalesce(s.check_in_opens_at,s.starts_at) arrival,s.starts_at
              from activity_session s where s.activity_id=? and s.id=? for update
            """,(rs,i)->new Session(id,rs.getBoolean("booking"),rs.getBoolean("before_close"),
                    rs.getBoolean("before_start"),rs.getBoolean("at_gate"),
                    ContestRecords.time(rs.getTimestamp("arrival")).substring(11,16),
                    ContestRecords.time(rs.getTimestamp("starts_at")).substring(0,10)),activity,id);
        MISSING.check(!rows.isEmpty());
        return rows.getFirst();
    }

    private String code(){
        return String.format(Locale.ROOT,"%08d",RANDOM.nextInt(100_000_000));
    }

    @Transactional
    public ObjectNode execute(UUID actor,String action,ObjectNode body,boolean ops) {
        Operation op=Operation.from(actor,action,body,ops);
        UUID prior=records.previous(op);
        if(prior!=null) {
            if("batch".equals(action))return awards.batchReceipt(actor,op.request());
            return records.one(prior,actor,ops);
        }
        if(!ops && action.equals("claim")) {
            UUID cert=awards.claim(actor,op.activity(),body);
            ObjectNode item=awards.one(cert,actor,false);
            records.audit(op,id(item,"activityId"),cert,1,JSON.createObjectNode());
            return item;
        }
        INVALID.check(op.activity()!=null);
        ObjectNode event=catalog.lock(op.activity());
        if(ops && (action.equals("quick") || action.equals("batch"))) {
            ObjectNode response=awards.offline(op,event,body);
            var issued=action.equals("batch") ? response.path("items").get(0) : response;
            records.audit(op,op.activity(),id(issued,"id"),1,JSON.createObjectNode()
                    .put("count",action.equals("batch")?response.get("items").size():1));
            return response;
        }
        boolean newEntry=!ops && action.equals("signup") && op.entry()==null;
        INVALID.check(newEntry || op.entry()!=null);
        UUID entry=newEntry?UUID.randomUUID():op.entry();
        var found=newEntry?null:db.queryForList("""
                select session_id,account_id from activity_contest_entry where id=? and activity_id=?
                  and (? or account_id=?)
                """,entry,op.activity(),ops,actor);
        if(found!=null && found.isEmpty()){
            MISSING.check(ops && action.equals("revoke"));
            String reason=text(body.path("reason"),300,true);
            awards.revokeOffline(op,reason);
            records.audit(op,op.activity(),entry,2,JSON.createObjectNode().put("reason",reason));
            return awards.one(entry,actor,true);
        }
        MODE.check(event.path("dedicated").asBoolean());
        UUID sid=newEntry?id(body,"sessionId"):(UUID)found.getFirst().get("session_id");
        UUID owner=newEntry?actor:(UUID)found.getFirst().get("account_id");
        var s=session(op.activity(),sid);
        ObjectNode old=newEntry?null:records.one(entry,actor,ops);
        String state=old==null?"":old.get("status").asText();
        if(old!=null)STALE.check(op.version()==old.get("version").asInt());
        int version=old==null?1:op.version()+1;
        ObjectNode audit=JSON.createObjectNode();
        String next;
        switch(action) {
            case "signup" -> {
                CLOSED.check(!newEntry || catalog.acceptsNewEntries());
                STATE.check(newEntry || ("待补充".equals(state) && id(body,"sessionId").equals(sid)));
                CLOSED.check(s.booking());
                catalog.read(op.activity(),null,false);
                STALE.check(integer(body.path("revision"),1,Integer.MAX_VALUE)==event.get("version").asInt()
                        && integer(body.path("noticeVersion"),0,Integer.MAX_VALUE)==event.get("activityVersion").asInt());
                next=apply(op,entry,s,body,event,newEntry);
                audit.put("revision",event.get("version").asInt()).put("noticeVersion",event.get("activityVersion").asInt())
                        .put("guardian",body.path("guardianConfirmed").asBoolean());
            }
            case "withdraw" -> {
                STATE.check(Set.of("待审核","待补充","待签到").contains(state) && s.beforeStart());
                next="CANCELLED";
                records.release(sid,old.path("members").size());
                db.update("update activity_contest_entry set code=null where id=?",entry);
            }
            case "return" -> {
                STATE.check(ops && s.beforeClose() && Set.of("待审核","待签到").contains(state));
                next="RETURNED";
                String reason=text(body.path("reason"),300,true);
                db.update("update activity_contest_entry set reason=?,code=null,slot=null,court=null,reviewed_at=null where id=?",reason,entry);
                audit.put("reason",reason);
            }
            case "approve" -> {
                STATE.check(ops && "待审核".equals(state) && !event.get("ended").asBoolean()
                        && "PUBLISHED".equals(event.get("status").asText()) && (s.beforeStart() || s.atGate()));
                next="APPROVED";
                String slot=text(body.path("slot"),5,true), court=text(body.path("court"),120,true);
                PROOF.check(BooleanNode.TRUE.equals(body.path("qualified")) && slot.matches("([01][0-9]|2[0-3]):[0-5][0-9]"));
                db.update("update activity_contest_entry set slot=?,court=?,code=?,reviewed_at=now(),reason=null where id=?",
                        slot,court,code(),entry);
                audit.put("slot",slot).put("court",court).put("qualified",true);
            }
            case "check" -> {
                STATE.check(ops && "待签到".equals(state) && s.atGate() && "PUBLISHED".equals(event.path("status").asText()));
                PROOF.check(sid.equals(id(body,"sessionId")));
                next="CHECKED";
                ArrayNode present=ContestPlayers.present(body.path("present"),old.path("members").size());
                String proof=text(body.path("code"),8,true);
                PROOF.check(proof.matches("[0-9]{8}") && db.update("""
                     update activity_contest_entry set present=?::jsonb,checked_at=now(),code=null where id=? and code=?
                     """,present.toString(),entry,proof)==1);
                audit.set("present",present);
            }
            case "publish" -> {
                STATE.check(ops && "已签到".equals(state) && old.path("present").size()>0);
                String score=text(body.path("score"),100,true),award=text(body.path("award"),32,true);
                INVALID.check("未获奖".equals(award)||ContestPlayers.contains(event.path("awards"),award));
                STALE.check(body.path("revision").asInt(-1)==event.get("version").asInt());
                if(!"未获奖".equals(award) && event.get("certEnabled").asBoolean())
                    awards.online(op,event,old,award,owner,version);
                next="PUBLISHED";
                db.update("update activity_contest_entry set score=?,award=?,published_at=now(),reason=null where id=?",score,award,entry);
                audit.put("score",score).put("award",award);
            }
            case "revoke" -> {
                STATE.check(ops && "已发布".equals(state));
                String reason=text(body.path("reason"),300,true);
                awards.revokeOnline(op,reason);
                next="CHECKED";
                db.update("update activity_contest_entry set score=null,award=null,published_at=null,reason=? where id=?",reason,entry);
                audit.put("reason",reason);
            }
            default -> throw new com.lowaltitude.inspection.ops.common.OpsException(INVALID);
        }
        db.update("update activity_contest_entry set status=?,version=?,updated_at=now() where id=?",next,version,entry);
        records.audit(op,op.activity(),entry,version,audit);
        records.notice(owner,entry,version,next);
        return records.one(entry,actor,ops);
    }

    private String apply(Operation op,UUID entry,Session session,ObjectNode body,ObjectNode event,boolean create) {
        ArrayNode people=ContestPlayers.roster(event,body);
        int seats=people.size();
        String team=seats==1?"":text(body.path("team"),24,true);
        String group=ContestPlayers.option(event.path("groups"),body.path("group"));
        String region=ContestPlayers.option(event.path("regions"),body.path("region"));
        // The session is already locked. Identical names with different schools or teachers are distinct.
        var keys=new HashSet<String>();
        people.forEach(p->keys.add(ContestPlayers.key(p)));
        db.query("""
            select team,people from activity_contest_entry
             where session_id=? and id<>? and status<>'CANCELLED'
            """,rs->{
                DUPLICATE.check(team.isEmpty() || !team.equalsIgnoreCase(rs.getString("team")));
                for(var p:ContestRecords.array(rs.getString("people")))DUPLICATE.check(!keys.contains(ContestPlayers.key(p)));
            },session.id(),entry);
        if(create){
            CLOSED.check(db.update("""
                update activity_session set enrolled_count=enrolled_count+?,version=version+1,updated_at=now()
                 where id=? and capacity-enrolled_count>=? and enrollment_closes_at>clock_timestamp()
                """,seats,session.id(),seats)==1);
            db.update("""
                insert into activity_contest_entry(id,activity_id,session_id,account_id,status,revision,notice_version,
                     seats,team,group_name,region,people,guardian_confirmed,consent_at)
                values(?,?,?,?,'REVIEW',?,?,?,?,?,?,?::jsonb,?,now())
                """,entry,op.activity(),session.id(),op.actor(),event.get("version").asInt(),
                    event.get("activityVersion").asInt(),seats,team,group,region,people.toString(),
                    body.path("guardianConfirmed").asBoolean());
        } else {
            STATE.check(db.update("""
                 update activity_contest_entry set team=?,group_name=?,region=?,people=?::jsonb,revision=?,
                    notice_version=?,guardian_confirmed=?,consent_at=now(),reason=null
                 where id=? and seats=?
                 """,team,group,region,people.toString(),event.get("version").asInt(),event.get("activityVersion").asInt(),
                 body.path("guardianConfirmed").asBoolean(),entry,seats)==1);
        }
        if(event.get("review").asBoolean())return "REVIEW";
        db.update("update activity_contest_entry set code=?,court=?,slot=?,reviewed_at=now() where id=?",
                code(),event.get("place").asText(),session.slot(),entry);
        return "APPROVED";
    }
}
