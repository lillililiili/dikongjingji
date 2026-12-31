package com.lowaltitude.inspection.partners;

import static com.lowaltitude.inspection.partners.Partner.*;
import static com.lowaltitude.inspection.partners.Partner.Error.*;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

import com.lowaltitude.inspection.notification.application.NewNotification;
import com.lowaltitude.inspection.notification.application.NotificationCategory;
import com.lowaltitude.inspection.notification.application.NotificationService;
import com.lowaltitude.inspection.notification.application.NotificationTargetType;
import com.lowaltitude.inspection.ops.OpsActor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class PartnerRequests {
    private final JdbcTemplate db;
    private final PartnerResources resources;
    private final PartnerReader reader;
    private final NotificationService notices;

    PartnerRequests(JdbcTemplate db, PartnerResources resources, PartnerReader reader, NotificationService notices) {
        this.db = db;
        this.resources = resources;
        this.reader = reader;
        this.notices = notices;
    }

    @Transactional
    Receipt apply(UUID owner, Apply form) {
        require(form != null && form.commandId()!=null);
        String kind = text(form.kind(),20,true);
        require("城市合伙人".equals(kind) || BUSINESS.contains(kind));
        String city = text(form.cityCode(),16,true);
        String contact = text(form.contact(),30,true);
        String phone = text(form.phone(),11,true);
        if (!form.consent() || !phone.matches("1[3-9][0-9]{9}")) throw CONTACT.failure();
        String company = text(form.company(),80,false);
        String intro = text(form.intro(),500,true);
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", (r,i) -> true,"partner:"+owner);
        // 同一提交键的重试不依赖当前上架状态，不重复创建意向。
        var prior = db.query("SELECT * FROM partner_request WHERE owner_id=? AND command_id=?", (r,i) -> {
            if (!kind.equals(r.getString("kind")) || !city.equals(r.getString("city_code"))
                    || !Objects.equals(form.resourceId(),r.getObject("resource_id"))
                    || !Objects.equals(form.resourceVersion(),r.getObject("resource_version"))
                    || !contact.equals(reader.read(r,"contact")) || !phone.equals(reader.read(r,"phone"))
                    || !company.equals(reader.read(r,"company")) || !intro.equals(reader.read(r,"intro"))) {
                throw CHANGED.failure();
            }
            return new Receipt(r.getObject("id",UUID.class),1,"提交申请");
        }, owner,form.commandId());
        if (!prior.isEmpty()) return prior.getFirst();
        // 未开放服务的在册城市也可提交普通意向，但城市专属资源仍须当场复核。
        String cityName = db.query("SELECT city_name FROM platform_city WHERE city_code=? AND status='ACTIVE' FOR SHARE",
                (r,i) -> r.getString(1),city).stream().findFirst().orElseThrow(CITY::failure);
        resources.checkLive(city,kind,form.resourceId(),form.resourceVersion());
        UUID id = UUID.randomUUID();
        int inserted = db.update("""
                INSERT INTO partner_request(id,owner_id,command_id,kind,city_code,city_name,resource_id,resource_version,
                       contact_ciphertext,phone_ciphertext,company_ciphertext,intro_ciphertext)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
                """,id,owner,form.commandId(),kind,city,cityName,form.resourceId(),form.resourceVersion(),
                reader.encrypt(contact),reader.encrypt(phone),reader.encrypt(company),reader.encrypt(intro));
        if (inserted==0) throw DUPLICATE.failure();
        return progress(id,1,"提交申请",owner,"","已收到申请，等待平台联系。","");
    }

    @Transactional
    Receipt supplement(UUID owner, Supplement form) {
        require(form!=null && form.id()!=null && form.version()>0);
        String message = text(form.reply(),500,true);
        int changed = db.update("""
                UPDATE partner_request SET version=version+1,status='已补充',updated=clock_timestamp()
                WHERE id=? AND owner_id=? AND version=? AND status='待补充'
                """,form.id(),owner,form.version());
        if (changed!=1) throw CHANGED.failure();
        return progress(form.id(),form.version()+1,"已补充",owner,"",message,"");
    }

    @Transactional
    Receipt follow(OpsActor operator, Follow form) {
        require(form!=null && form.id()!=null && form.version()>0 && form.status()!=null && FEEDBACK.contains(form.status()));
        String reply=text(form.reply(),300,true), note=text(form.note(),300,false);
        UUID recipient=db.query("""
                UPDATE partner_request SET version=version+1,status=?,updated=clock_timestamp()
                WHERE id=? AND version=? AND status IN ('提交申请','已补充','跟进中','待补充')
                RETURNING owner_id
                """,(r,i) -> r.getObject(1,UUID.class),form.status(),form.id(),form.version())
                .stream().findFirst().orElseThrow(CHANGED::failure);
        Receipt event=progress(form.id(),form.version()+1,form.status(),operator.accountId(),operator.displayName(),reply,note);
        notices.record(new NewNotification(recipient,NotificationCategory.SERVICE_PROGRESS,"PARTNER_PROGRESS",
                "合作申请 · "+event.status(),"请在合作中心的「我的申请」查看反馈。",
                NotificationTargetType.PARTNER_REQUEST,event.id(),null,"partner:"+event.id()+":"+event.version(),Instant.now()));
        return event;
    }

    private Receipt progress(UUID id, int version, String status, UUID actor, String name, String reply, String note) {
        db.update("""
                INSERT INTO partner_progress(request_id,version,status,actor_id,actor_name,reply_ciphertext,note_ciphertext)
                VALUES (?,?,?,?,?,?,?)
                """,id,version,status,actor,name,reader.encrypt(reply),reader.encrypt(note));
        return new Receipt(id,version,status);
    }
}
