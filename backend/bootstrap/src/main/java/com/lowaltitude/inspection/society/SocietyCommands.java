package com.lowaltitude.inspection.society;

import static com.lowaltitude.inspection.society.Society.*;
import static com.lowaltitude.inspection.society.Society.Fault.*;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class SocietyCommands {
    private final JdbcTemplate db;
    private final SocietyDirectory directory;
    public SocietyCommands(JdbcTemplate db, SocietyDirectory directory) {
        this.db = db;
        this.directory = directory;
    }

    @Transactional
    public Receipt execute(UUID actor, Action action, Command c) {
        INVALID.require(c.requestId() != null && c.version() != null);
        // 排序涉及相邻的两家学会，短事务按同一顺序串行化，读目录不受影响。
        db.execute("lock table content_society in share row exclusive mode");
        var prior = db.query("select society_id,version,action from content_society_audit where actor=? and request_id=?",
                (r,i) -> {
                    STALE.require(r.getString(3).equals(action.name()) &&
                            (c.societyId() == null || c.societyId().equals(r.getObject(1,UUID.class))));
                    return new Receipt(r.getObject(1,UUID.class),r.getInt(2));
                },actor,c.requestId());
        if (!prior.isEmpty()) return prior.getFirst();

        boolean create = c.societyId() == null;
        INVALID.require(!create || (action == Action.SAVE && c.version() == 0));
        UUID id = create ? UUID.randomUUID() : c.societyId();
        if (!create) {
            STALE.require(db.update("""
                    update content_society set version=version+1, updated_at=now() where id=? and version=?
                    """,id,c.version()) == 1);
        }
        UUID member = c.memberId();
        switch (action) {
            case SAVE -> profile(id, c, create);
            case PUBLISH -> {
                INVALID.require(c.published() != null);
                db.update("update content_society set published=? where id=?", c.published(), id);
            }
            case MEMBER -> member = editMember(id,actor,c);
            case REMOVE -> MISSING.require(db.update(
                    "delete from content_society_member where id=? and society_id=? and kind=?",
                    member,id,kind(c).name()) == 1);
            case MOVE -> move(id,c);
        }
        db.update("""
              insert into content_society_audit(actor,request_id,society_id,action,member_id,version,published,visible,consent)
              select ?,?,s.id,?,?,s.version,s.published,m.visible,m.consent
              from content_society s left join content_society_member m on m.society_id=s.id and m.id=? where s.id=?
              """,actor,c.requestId(),action.name(),member,member,id);
        return new Receipt(id,c.version()+1);
    }

    private void profile(UUID id, Command c, boolean create) {
        String province = clean(c.province(),50,true);
        String city = clean(c.cityCode(),12,false);
        String name = clean(c.name(),80,true), intro = clean(c.intro(),500,true);
        String logo = directory.key(c.logo()), contact = clean(c.contact(),90,false);
        INVALID.require(Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from platform_city where status='ACTIVE'
                  and province_name=? and (?='' or city_code=?))
                """,Boolean.class,province,city,city)));
        if (create) {
            db.update("""
                    insert into content_society(name,province,city_code,intro,contact,logo,published,id)
                    values (?,?,?,?,?,?,?,?)
                    """,name,province,city,intro,contact,logo,Boolean.TRUE.equals(c.published()),id);
        } else {
            db.update("""
                    update content_society set name=?,province=?,city_code=?,intro=?,contact=?,logo=?,
                      published=coalesce(?,published) where id=?
                    """,name,province,city,intro,contact,logo,c.published(),id);
        }
    }

    private static Kind kind(Command c) {
        INVALID.require(c.kind() != null);
        return c.kind();
    }

    private UUID editMember(UUID id, UUID actor, Command c) {
        Kind kind = kind(c);
        boolean person = kind.person(), visible = Boolean.TRUE.equals(c.visible());
        boolean consent = person && Boolean.TRUE.equals(c.consent());
        CONSENT.require(!visible || !person || consent);
        String name = clean(c.name(),person ? 30 : 60,true);
        String role = kind == Kind.LEADER ? clean(c.role(),18,true) : "";
        String org = person ? clean(c.org(),70,false) : "";
        String intro = person ? "" : clean(c.intro(),200,false);
        String logo = directory.key(c.logo());
        UUID member = c.memberId() == null ? UUID.randomUUID() : c.memberId();
        if (c.memberId() == null) {
            db.update("""
                    insert into content_society_member(society_id,kind,name,role,org,intro,logo,visible,
                      consent,consent_by,consent_at,id) values(?,?,?,?,?,?,?,?,?,?,case when ? then now() end,?)
                    """,id,kind.name(),name,role,org,intro,logo,visible,consent,consent ? actor : null,consent,member);
        } else {
            MISSING.require(db.update("""
                    update content_society_member set name=?,role=?,org=?,intro=?,logo=?,visible=?,
                      consent=?,consent_by=?,consent_at=case when ? then now() end,version=version+1,updated_at=now()
                    where id=? and society_id=? and kind=?
                    """,name,role,org,intro,logo,visible,consent,consent ? actor : null,consent,member,id,kind.name()) == 1);
        }
        return member;
    }

    private void move(UUID id, Command c) {
        INVALID.require(c.step() != null && (c.step() == -1 || c.step() == 1));
        boolean member = c.memberId() != null;
        var ordered = member
                ? db.query("select id from content_society_member where society_id=? and kind=? order by position,id",
                    (r,i) -> r.getObject(1,UUID.class),id,kind(c).name())
                : db.query("select id from content_society order by position,id",(r,i) -> r.getObject(1,UUID.class));
        UUID selected = member ? c.memberId() : id;
        int index = ordered.indexOf(selected);
        MISSING.require(index >= 0);
        int next = index + c.step();
        STALE.require(next >= 0 && next < ordered.size());
        UUID adjacent = ordered.get(next);
        if (member) {
            db.update("""
                    update content_society_member a set position=b.position,updated_at=now(),version=a.version+1
                    from content_society_member b where a.id in (?,?) and b.id in (?,?) and b.id<>a.id
                    """,selected,adjacent,selected,adjacent);
        } else {
            db.update("""
                    update content_society a set position=b.position,updated_at=now(),
                      version=a.version+case when a.id=? then 0 else 1 end
                    from content_society b where a.id in (?,?) and b.id in (?,?) and b.id<>a.id
                    """,selected,selected,adjacent,selected,adjacent);
        }
    }
}
