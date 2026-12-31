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
import com.lowaltitude.inspection.notification.application.ContestNotices;
import com.lowaltitude.inspection.ops.common.OpsException;
import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.AccessDeniedException;

@Service
@ConditionalOnProperty(prefix="spring.datasource",name="url")
public class ContestAwards {
    private final JdbcTemplate db;
    private final ContestNotices messages;
    private final Set<String> issuers;
    @Value("${contest.issue-enabled:true}")
    private boolean issueEnabled=true;
    @Value("${contest.export-enabled:true}")
    private boolean exportEnabled=true;
    @Value("${contest.claim-enabled:true}")
    private boolean claimEnabled=true;
    private static final SecureRandom RANDOM=new SecureRandom();

    public ContestAwards(JdbcTemplate db,ContestNotices messages,@Value("${contest.issuers:}") String accounts) {
        this.db=db;this.messages=messages;
        this.issuers=new HashSet<>(Arrays.asList(accounts.replace(" ","").split(",")));
    }

    public boolean issuer(UUID actor){return issuers.contains(actor.toString());}
    void requireIssuer(UUID actor) {
        if(!issuer(actor))throw new AccessDeniedException("contest issuer authorization required");
    }

    private static ObjectNode printing(ObjectNode event,String date){
        ObjectNode print=JSON.createObjectNode();
        for(String k:List.of("title","issuerName","background","fields","layout"))print.set(k,event.get(k));
        print.put("date",date.isEmpty()?LocalDate.now(ContestCatalog.ZONE).toString():date);
        return print;
    }

    private UUID issue(Operation op,ObjectNode event,UUID owner,int version,int index,JsonNode player,String award,String date) {
        UUID id=UUID.randomUUID();
        String number="RR-"+id.toString().replace("-","").toUpperCase(Locale.ROOT);
        ObjectNode card=JSON.createObjectNode().put("number",number).put("award",award);
        for(String key:List.of("name","teacher","school"))card.put(key,player.path(key).asText(""));
        card.putObject("extra");
        String claim=owner==null?HexFormat.of().withUpperCase().formatHex(RANDOM.generateSeed(6)):null;
        db.update("""
            insert into activity_contest_certificate(id,activity_id,entry_id,result_version,member_index,number,
               holder,issuer,card,printing,claim_code,batch_id) values(?,?,?,?,?,?,?,?,?::jsonb,?::jsonb,?,?)
            """,id,op.activity(),op.entry(),version,index,number,owner,op.actor(),card.toString(),
                printing(event,date).toString(),claim,op.request());
        return id;
    }

    void online(Operation op,ObjectNode event,ObjectNode entry,String award,UUID owner,int version) {
        requireIssuer(op.actor());
        STATE.check(issueEnabled);
        for(var p:entry.path("present")) {
            int index=p.asInt();
            issue(op,event,owner,version,index,entry.path("members").get(index),award,entry.path("sessionDate").asText());
        }
    }

    ObjectNode offline(Operation op,ObjectNode event,ObjectNode body){
        requireIssuer(op.actor());
        STATE.check(issueEnabled && event.get("certEnabled").asBoolean() && "PUBLISHED".equals(event.get("status").asText())
                && op.entry()==null && BooleanNode.TRUE.equals(body.path("verified")));
        STALE.check(event.get("version").asInt()==body.path("revision").asInt(-1));
        boolean batch="batch".equals(op.action());
        if(batch) {
            var required=new HashSet<>(Set.of("姓名","奖项"));
            for(var field:event.path("fields"))
                if(Set.of("学校","指导老师").contains(field.asText()))required.add(field.asText());
            var headers=body.path("headers");
            INVALID.check(headers.isArray() && headers.size()==required.size());
            for(var header:headers)INVALID.check(required.remove(text(header,32,true)));
        }
        JsonNode rows=batch?body.path("rows"):JSON.createArrayNode().add(body);
        INVALID.check(rows.isArray() && !rows.isEmpty() && rows.size()<=200);
        var seen=new HashSet<String>();
        int i=0;
        UUID id=null;
        for(var raw:rows){
            try {
                String award=ContestPlayers.option(event.get("awards"),raw.path("award"));
                ObjectNode person=ContestPlayers.player(event.get("fields"),raw,true);
                DUPLICATE.check(seen.add(person.toString()+award));
                DUPLICATE.check(!Boolean.TRUE.equals(db.queryForObject("""
                    select exists(select 1 from activity_contest_certificate where activity_id=? and revoked_at is null
                    and card->>'name'=? and card->>'teacher'=? and card->>'school'=? and card->>'award'=?)
                    """,Boolean.class,op.activity(),person.path("name").asText(),person.path("teacher").asText(),
                    person.path("school").asText(),award)));
                id=issue(op,event,null,1,i,person,award,event.path("date").asText());
                i++;
            } catch(OpsException failure){
                if(!batch)throw failure;
                throw new OpsException(failure.error(),Map.of("row",i+2));
            }
        }
        return batch?batchReceipt(op.actor(),op.request()):one(id,op.actor(),true);
    }

    private static ObjectNode row(ResultSet r,boolean ops)throws SQLException {
        var card=parse(r.getString("card"));
        boolean revoked=r.getTimestamp("revoked_at")!=null;
        var spec=parse(r.getString("printing"));
        ObjectNode item=JSON.createObjectNode().put("id",r.getString("id")).put("activityId",r.getString("activity_id"))
                .put("kind","quick").put("title",spec.get("title").asText()).put("version",revoked?2:1)
                .put("status",revoked?"已撤回":"已发布").put("team",card.get("name").asText())
                .put("group","").put("region","").put("created",ContestRecords.time(r.getTimestamp("issued_at")))
                .put("published",ContestRecords.time(r.getTimestamp("issued_at")))
                .put("updated",ContestRecords.time(r.getTimestamp(revoked?"revoked_at":"issued_at")))
                .put("claimed",r.getObject("holder")!=null).put("award",card.get("award").asText());
        ObjectNode member=card.deepCopy();
        member.remove(List.of("number","award"));
        item.putArray("members").add(member);
        var certs=item.putArray("certs");
        if(!revoked){
            certs.add(card);
            item.set("printing",spec);
            if(ops && r.getString("claim_code")!=null)item.put("claim",r.getString("claim_code"));
        } else {
            item.put("reason",r.getString("reason"));
            item.put("revokedNumber",r.getString("number"));
        }
        return item;
    }
    private static final String OFFLINE="select * from activity_contest_certificate where entry_id is null and ";
    ObjectNode one(UUID id,UUID actor,boolean ops){
        if(ops)requireIssuer(actor);
        var rows=db.query(OFFLINE+"id=? and (? or holder=?)",(r,i)->row(r,ops),id,ops,actor);
        MISSING.check(!rows.isEmpty());
        return rows.getFirst();
    }
    List<ObjectNode> list(UUID actor,UUID activity,boolean ops) {
        if(ops)requireIssuer(actor);
        return db.query(OFFLINE+(ops?"activity_id=?":"holder=?")+" order by issued_at desc,member_index",
            (r,i)->row(r,ops),ops?activity:actor);
    }
    ObjectNode batchReceipt(UUID actor,UUID request){
        requireIssuer(actor);
        ObjectNode result=JSON.createObjectNode();
        result.putArray("items").addAll(db.query(OFFLINE+"issuer=? and batch_id=? order by member_index",
                (r,i)->row(r,true),actor,request));
        return result;
    }

    // This short transaction counts unsuccessful attempts as well as successful claims.
    @Transactional(propagation=org.springframework.transaction.annotation.Propagation.REQUIRES_NEW)
    public void attempt(UUID account){
        Integer attempts=db.queryForObject("""
            insert into activity_contest_claim_attempt as a(account_id,starts_at,tries) values(?,now(),1)
            on conflict(account_id) do update set
              tries=case when a.starts_at<=now()-interval '1 minute' then 1 else a.tries+1 end,
              starts_at=case when a.starts_at<=now()-interval '1 minute' then now() else a.starts_at end
            returning tries
            """,Integer.class,account);
        STATE.check(attempts!=null && attempts<=10);
    }
    UUID claim(UUID actor,UUID activity,ObjectNode body) {
        STATE.check(claimEnabled);
        String code=text(body.path("claim"),12,true).toUpperCase(Locale.ROOT);
        MISSING.check(code.matches("[A-F0-9]{12}"));
        CONSENT.check(BooleanNode.TRUE.equals(body.path("authorized")));
        var ids=db.queryForList("""
            update activity_contest_certificate set holder=?,claimed_at=now(),claim_code=null
            where claim_code=? and holder is null and revoked_at is null and entry_id is null
             and (?::uuid is null or activity_id=?) returning id
            """,UUID.class,actor,code,activity,activity);
        MISSING.check(!ids.isEmpty());
        UUID id=ids.getFirst();
        messages.send(actor,id,1,"CLAIMED","电子证书已领取");
        return id;
    }
    void revokeOnline(Operation op,String reason) {
        if(db.update("""
              update activity_contest_certificate set revoked_at=now(),revoked_by=?,reason=?
              where entry_id=? and revoked_at is null
              """,op.actor(),reason,op.entry())>0)requireIssuer(op.actor());
    }
    void revokeOffline(Operation op,String reason){
        requireIssuer(op.actor());
        STALE.check(op.version()==1 && db.update("""
            update activity_contest_certificate set revoked_at=now(),revoked_by=?,reason=?,claim_code=null
            where id=? and activity_id=? and entry_id is null and revoked_at is null
            """,op.actor(),reason,op.entry(),op.activity())==1);
        var holder=db.queryForObject("select holder from activity_contest_certificate where id=?",UUID.class,op.entry());
        messages.send(holder,op.entry(),2,"REVOKED","电子证书已撤回");
    }

    @Transactional
    public ObjectNode export(UUID actor,boolean ops,ObjectNode body) {
        if(ops)requireIssuer(actor);
        STATE.check(exportEnabled);
        String number=text(body.path("number"),40,true);
        var data=db.query("""
              select * from activity_contest_certificate where number=? and revoked_at is null
                and (? or holder=?) for share
              """,(r,i)->{
            UUID cert=r.getObject("id",UUID.class);
            ObjectNode result=JSON.createObjectNode();
            result.set("card",parse(r.getString("card")));
            result.set("printing",parse(r.getString("printing")));
            result.put("certificateId",cert.toString()).put("activityId",r.getString("activity_id"));
            if(ops && r.getString("claim_code")!=null)result.put("claim",r.getString("claim_code"));
            return result;
        },number,ops,actor);
        MISSING.check(!data.isEmpty());
        ObjectNode result=data.getFirst();
        db.update("""
            insert into activity_contest_log(actor_id,request_id,activity_id,entry_id,action,version)
                values(?,?,?,?,'export',1)
            """,actor,UUID.randomUUID(),id(result,"activityId"),id(result,"certificateId"));
        return result;
    }
}
