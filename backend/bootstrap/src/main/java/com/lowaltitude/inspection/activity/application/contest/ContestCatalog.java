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
import java.time.*;
import java.time.format.DateTimeFormatter;
import org.springframework.beans.factory.annotation.Value;

@Service
@ConditionalOnProperty(prefix="spring.datasource",name="url")
public class ContestCatalog {
    static final ZoneId ZONE=ZoneId.of("Asia/Shanghai");
    static final DateTimeFormatter TIME=DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ssXXX").withZone(ZONE);
    static final String VISIBLE="""
            a.status='PUBLISHED' and a.type='CONTEST' and not o.listing_suspended
            and o.status='ACTIVE' and p.status='ACTIVE' and p.service_status='OPEN'
            """;
    private final JdbcTemplate db;
    private final Set<String> hosts;
    @Value("${contest.signup-enabled:true}")
    private boolean signupEnabled=true;
    boolean acceptsNewEntries(){return signupEnabled;}

    public ContestCatalog(JdbcTemplate db,@Value("${contest.report-hosts:mp.weixin.qq.com}") String hosts) {
        this.db=db;
        this.hosts=new HashSet<>(Arrays.asList(hosts.toLowerCase(Locale.ROOT).split(",")));
    }

    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public ObjectNode read(UUID id, String city, boolean ops) {
        String sql="""
            select a.*,o.organization_name,p.city_name,c.spec,c.revision,
              exists(select 1 from activity_contest_entry x where x.activity_id=a.id) as frozen
            from activity a join identity_organization o on a.organizer_id=o.id
            join platform_city p on p.city_code=a.city_code left join activity_contest c on c.activity_id=a.id
            where a.id=? and a.type='CONTEST' and a.status <> 'DELETED'
            """ + (ops?"":" and "+VISIBLE);
        var rows=db.query(sql,(rs,i)->{
            String stored=rs.getString("spec");
            ObjectNode e=stored==null?defaults():parse(stored);
            // Initial editor choices must never appear as published rules on legacy activities.
            if(stored==null && !ops) {
                e.putArray("groups");
                e.putArray("awards");
                e.putArray("fields");
            }
            boolean dedicated=rs.getObject("contest_size")!=null;
            if(!ops) MISSING.check(city==null || city.equals(rs.getString("city_code")));
            e.put("id",id.toString()).put("version",rs.getInt("revision")).put("activityVersion",rs.getInt("version"))
                .put("title",rs.getString("title")).put("subtitle",rs.getString("subtitle"))
                .put("city",rs.getString("city_code")).put("cityName",rs.getString("city_name"))
                .put("place",rs.getString("venue_name")).put("cover",rs.getString("cover_url"))
                .put("status",rs.getString("status")).put("notice",rs.getString("enrollment_notice"))
                .put("priceMode",rs.getString("price_mode")).put("native",!dedicated).put("dedicated",dedicated)
                .put("issuerName",e.path("issuer").asText().isBlank()?rs.getString("organization_name"):e.get("issuer").asText());
            if(rs.getObject("price_amount_minor")==null)e.putNull("amount");
            else e.put("amount",rs.getLong("price_amount_minor"));
            e.putObject("signed");
            if(ops) e.put("canChoose",rs.getBoolean("draft_only_since_creation")).put("frozen",rs.getBoolean("frozen"));
            return e;
        },id);
        MISSING.check(!rows.isEmpty());
        ObjectNode event=rows.getFirst();
        var sessions=event.putArray("sessions");
        db.query("""
                select id,label,starts_at,coalesce(ends_at,starts_at) finish,coalesce(check_in_opens_at,starts_at) arrival,
                  capacity-enrolled_count remaining, sale_status='ON_SALE' and enrollment_closes_at>now() available,
                  coalesce(ends_at,starts_at)<=now() ended
                from activity_session where activity_id=? and status='ACTIVE' order by starts_at,id
                """,rs -> {
            int left=rs.getInt("remaining");
            int size=event.path("native").asBoolean()?1:event.get("size").asInt();
            sessions.addObject().put("id",rs.getString("id")).put("label",rs.getString("label"))
                    .put("start",TIME.format(rs.getTimestamp("starts_at").toInstant()))
                    .put("end",TIME.format(rs.getTimestamp("finish").toInstant()))
                    .put("at",TIME.format(rs.getTimestamp("arrival").toInstant()).substring(11,16))
                    .put("left",left).put("ended",rs.getBoolean("ended"))
                    .put("open",rs.getBoolean("available") && left>=size);
        },id);
        boolean ended=!sessions.isEmpty(), accepting=false;
        String date="";
        for(var s:sessions){
            if(!s.get("ended").asBoolean())ended=false;
            if(!accepting)date=s.get("start").asText().substring(0,10);
            if(s.get("open").asBoolean())accepting=true;
        }
        return event.put("ended",ended).put("accepting",accepting && (signupEnabled || event.path("native").asBoolean()) && event.path("status").asText().equals("PUBLISHED"))
                .put("date",date);
    }

    public ObjectNode summary() {
        ObjectNode out=JSON.createObjectNode();
        db.query("""
            select a.id, count(e.id) records, count(e.id) filter(where e.status='REVIEW') pending,
             count(e.id) filter(where e.status not in ('PUBLISHED','CANCELLED')) unfinished,
             (select max(coalesce(ends_at,starts_at))<=now() from activity_session s
                where s.activity_id=a.id and s.status='ACTIVE') ended
            from activity a left join activity_contest_entry e on a.id=e.activity_id
            where a.type='CONTEST' and a.status<>'DELETED' group by a.id
            """,rs -> {
            out.putObject(rs.getString("id")).put("records",rs.getInt("records")).put("ended",rs.getBoolean("ended"))
                .put("pending",rs.getInt("pending")).put("unfinished",rs.getInt("unfinished"));
        });
        return out;
    }

    ObjectNode lock(UUID id) {
        MISSING.check(!db.queryForList("select id from activity where id=? and type='CONTEST' and status<>'DELETED' for update",id).isEmpty());
        return read(id,null,true);
    }

    @Transactional
    public ObjectNode change(OpsActor actor, ObjectNode body, boolean copy) {
        UUID source=id(body,"activityId"), request=id(body,"requestId");
        ObjectNode current=lock(source);
        String action=copy?"copy":"configure";
        var previous=db.query("select action,activity_id,detail->>'source' from activity_contest_log where actor_id=? and request_id=?",
                (rs,n)->{
                    STALE.check(action.equals(rs.getString(1)) && source.toString().equals(rs.getString(3)));
                    return rs.getObject(2,UUID.class);
                },actor.accountId(),request);
        if(!previous.isEmpty())return copy?copyReceipt(previous.getFirst()):current;
        STALE.check(integer(body.path("version"),0,Integer.MAX_VALUE)==current.get("version").asInt()
            && integer(body.path("activityVersion"),0,Integer.MAX_VALUE)==current.get("activityVersion").asInt());
        UUID target=source;
        if(copy) {
            target=duplicate(actor,source);
            current.putArray("reports");
            current.put("dedicated",false);
        }
        Map<UUID,String> assets=new LinkedHashMap<>();
        var spec=validate(copy?current:body,hosts,assets);
        boolean dedicated=spec.get("dedicated").asBoolean();
        if(!copy) {
            if(current.get("frozen").asBoolean())
                FROZEN.check(FROZEN_FIELDS.stream().allMatch(k -> spec.path(k).equals(current.path(k))));
            if(dedicated!=current.get("dedicated").asBoolean()
                    || (dedicated && !spec.get("size").equals(current.get("size"))))
                MODE.check(current.path("canChoose").asBoolean());
            if(dedicated) MODE.check(Boolean.TRUE.equals(db.queryForObject("""
                select type='CONTEST' and price_mode='FREE' and not waitlist_allowed
                  and min_age is null and max_age is null
                  and not exists (select 1 from activity_enrollment where activity_id=a.id)
                  and not exists (select 1 from activity_waitlist where activity_id=a.id)
                from activity a where id=?
                """,Boolean.class,target)));
        }
        for(var asset:assets.entrySet()){
            FILE.check(Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from activity_contest_file f where id=? and media_type like ?
                  and (operator_id=? or exists(select 1 from activity_contest c where c.activity_id=? and f.id=any(c.assets))))
                """,Boolean.class,asset.getKey(),asset.getValue()+"%",actor.accountId(),source)));
        }
        db.update("""
            insert into activity_contest(activity_id,spec,operator_id,assets)
            values(?,?::jsonb,?,?::uuid[]) on conflict(activity_id) do update set spec=excluded.spec,
            assets=excluded.assets,revision=activity_contest.revision+1,operator_id=excluded.operator_id,updated_at=now()
            """,target,spec.toString(),actor.accountId(),"{"+String.join(",",assets.keySet().stream().map(UUID::toString).toList())+"}");
        db.update("update activity set contest_size=?,updated_at=now() where id=?",
                dedicated?spec.get("size").asInt():null,target);
        db.update("""
            insert into activity_contest_log(actor_id,request_id,activity_id,action,version,detail)
            select ?,?,activity_id,?,revision,jsonb_build_object('source',?::text) from activity_contest where activity_id=?
            """,actor.accountId(),request,action,source.toString(),target);
        return copy?copyReceipt(target):read(target,null,true);
    }

    private static ObjectNode copyReceipt(UUID target) {
        return JSON.createObjectNode().put("activityId",target.toString());
    }

    private UUID duplicate(OpsActor actor,UUID source) {
        UUID target=UUID.randomUUID();
        db.update("""
            insert into activity(id,organizer_id,co_organizer_id,type,title,subtitle,cover_url,city_code,venue_name,
                venue_address,venue_location,price_mode,price_amount_minor,currency,min_age,max_age,eligibility_note,
                seat_note,refund_note,waitlist_allowed,team_enrollment_allowed,enrollment_notice,arrival_note)
            select ?,organizer_id,co_organizer_id,type,left(title,54)||'（副本）',subtitle,cover_url,city_code,venue_name,
                venue_address,venue_location,price_mode,price_amount_minor,currency,min_age,max_age,eligibility_note,
                seat_note,refund_note,waitlist_allowed,team_enrollment_allowed,enrollment_notice,arrival_note
            from activity where id=?
            """,target,source);
        db.update("""
            insert into activity_gallery_image(activity_id,sort_order,url)
            select ?,sort_order,url from activity_gallery_image where activity_id=?
            """,target,source);
        db.update("""
            insert into activity_ops_change(activity_id,subject_type,subject_id,action,summary,operator_id,operator_name,changed_at)
            values(?,'ACTIVITY',?,'CREATE','复制赛事为新草稿，请核对附件并添加新场次',?,?,now())
            """,target,target,actor.accountId(),actor.displayName());
        return target;
    }
}
