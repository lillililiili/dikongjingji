package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.Circle.*;
import static com.lowaltitude.inspection.content.application.CircleGate.Error.*;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.content.application.CircleIdentity.Actor;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
@Transactional
class CircleWriter {
    private static final Pattern CONTACT = Pattern.compile(
            "1[3-9][0-9]{9}|(?:微信|加微|威信|微号|wechat|wx|vx|qq|电话|手机|联系方式)(?:账号|号码|号|是)?[:=]?[a-z0-9_]{2,}"
            +"|https?://|www\\.|[\\w.+-]+@[\\w.-]+\\.\\w+");
    private static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");
    private final JdbcClient db;
    private final CircleReader read;
    private final CircleMedia media;
    private final ContentTextFilter filter;
    private final ObjectMapper json;
    private final boolean posting;

    CircleWriter(JdbcClient db, CircleReader read, CircleMedia media, ContentTextFilter filter,
                 ObjectMapper json, @Value(CircleGate.POSTING) boolean posting) {
        this.db=db;
        this.read=read;
        this.media=media;
        this.filter=filter;
        this.json=json;
        this.posting=posting;
    }

    record Owner(UUID id,int version,boolean banned) {}

    // 每个圈内身份串行写入，首次发言只创建空白档案，绝不复制通讯录或工作档案。
    Owner lock(Actor actor,boolean speaking) {
        if (speaking && !posting) throw PAUSED.failure();
        db.sql("""
                INSERT INTO circle_profile(id,account_id,identity_kind) VALUES (?,?,?)
                ON CONFLICT (account_id,identity_kind) DO NOTHING
                """).params(UUID.randomUUID(),actor.accountId(),kind(actor)).update();
        var owner=db.sql("""
                SELECT id,version,banned FROM circle_profile a WHERE account_id=? AND identity_kind=?
                  AND %s FOR NO KEY UPDATE
                """.formatted(CircleIdentity.visible("a"))).params(actor.accountId(),kind(actor)).query(Owner.class)
                .optional().orElseThrow(()->new ContentException(ContentException.Error.FORBIDDEN));
        if (speaking && owner.banned()) throw BANNED.failure();
        return owner;
    }

    static String text(String raw,int max,boolean required) {
        String value=raw==null ? "" : raw.strip();
        require((!required || !value.isBlank()) && value.codePointCount(0,value.length())<=max && value.indexOf('\0')<0);
        return value;
    }

    void review(String... fields) {
        String raw=Normalizer.normalize(String.join(" ",fields),Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
        String compact=raw.replaceAll("[\\s\\p{Z}\\p{Cf}._()·—-]+","");
        if (CONTACT.matcher(raw).find() || CONTACT.matcher(compact).find()) throw CircleGate.Error.CONTACT.failure();
        if (filter.blocks(raw)) throw new ContentException(ContentException.Error.COMMENT_BLOCKED);
    }

    private static List<String> array(List<String> values,int max) {
        if (values==null) return List.of();
        require(values.size()<=max && values.stream().noneMatch(s->s==null || s.isBlank()));
        return values;
    }

    Profile update(Actor actor,EditProfile form) {
        if (!form.publicConfirmed()) throw CONFIRM.failure();
        var owner=lock(actor,true);
        checkVersion(form.version(),owner.version());
        String name=text(form.name(),20,true),bio=text(form.bio(),200,false),city=text(form.cityCode(),16,false);
        String equipment=text(form.equipment(),100,false),avatar=text(form.avatarUrl(),100,false);
        var skills=array(form.skills(),8).stream().map(s->text(s,16,true)).distinct().toList();
        review(name,bio,equipment,String.join(" ",skills));
        if (!city.isEmpty()) read.checkCity(city);
        var works=array(form.works(),6);
        media.check(actor,works);
        if (!avatar.isEmpty()) media.check(actor,List.of(avatar));
        db.sql("""
                UPDATE circle_profile SET name=?,bio=?,city_code=?,equipment=?,skills=?,avatar_url=?,works=?,
                    public_confirmed=true,version=version+1,updated_at=now() WHERE id=?
                """).params(name,bio,city,equipment,skills.toArray(String[]::new),avatar,works.toArray(String[]::new),owner.id()).update();
        return read.member(owner.id(),owner.id());
    }

    private String fingerprint(Object value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(value)));
        } catch (JsonProcessingException | NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private record Receipt(UUID resultId,String fingerprint,String command) {}
    private UUID previous(UUID me,UUID key,String command,Object request) {
        require(key!=null);
        var previous=db.sql("SELECT result_id,fingerprint,command FROM circle_command WHERE owner_id=? AND request_id=?")
                .params(me,key).query(Receipt.class).optional();
        if (previous.isPresent()) {
            var receipt=previous.get();
            if (!command.equals(receipt.command()) || !receipt.fingerprint().equals(fingerprint(request)))
                throw new ContentException(ContentException.Error.IDEMPOTENCY_CONFLICT);
            return receipt.resultId();
        }
        int count=db.sql("""
                SELECT count(*) FROM circle_command WHERE owner_id=? AND command=? AND created_at>now()-interval '1 minute'
                """).params(me,command).query(Integer.class).single();
        if (count>=("SAVE".equals(command) ? 6 : 20)) throw FREQUENT.failure();
        return null;
    }

    private void record(UUID me,UUID key,String command,Object request,UUID result) {
        db.sql("INSERT INTO circle_command(owner_id,request_id,command,fingerprint,result_id) VALUES(?,?,?,?,?)")
                .params(me,key,command,fingerprint(request),result).update();
    }

    private static OffsetDateTime expiry(String input) {
        try {
            LocalDate today=LocalDate.now(BEIJING);
            LocalDate date=input==null || input.isBlank() ? today.plusDays(30) : LocalDate.parse(input);
            require(!date.isBefore(today) && !date.isAfter(today.plusDays(365)));
            return date.plusDays(1).atStartOfDay(BEIJING).minusSeconds(1).toOffsetDateTime();
        } catch (DateTimeException ex) {
            throw new IllegalArgumentException("invalid expiry");
        }
    }

    Post save(Actor actor,Save form,UUID key) {
        UUID me=lock(actor,true).id();
        UUID previous=previous(me,key,"SAVE",form);
        if (previous!=null) return read.find(me,previous,true,false);
        String category=text(form.category(),20,true);
        if (!"ALL".equals(form.cityCode())) read.checkCity(form.cityCode());
        require(db.sql("SELECT enabled FROM circle_category WHERE code=? FOR SHARE")
                .param(category).query(Boolean.class).optional().orElse(false));
        boolean share=category.equals("SHARE");
        String title=text(form.title(),60,true),body=text(form.body(),2000,true);
        String budget=share ? "" : text(form.budget(),60,false),work=share ? "" : text(form.workTime(),60,false);
        review(title,body,budget,work);
        String video=text(form.video(),100,false);
        var images=array(form.images(),9);
        media.check(actor,images);
        media.checkVideo(actor,video);
        var until=share ? null : expiry(form.expiresAt());
        UUID id=form.id();
        if (id==null) {
            id=UUID.randomUUID();
            db.sql("""
                    INSERT INTO circle_post(id,owner_id,category,city_code,title,body,budget,work_time,images,video,expires_at)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?)
                    """).params(id,me,category,form.cityCode(),title,body,budget,work,images.toArray(String[]::new),video,until).update();
        } else {
            require(form.version()!=null);
            int rows=db.sql("""
                    UPDATE circle_post SET category=?,city_code=?,title=?,body=?,budget=?,work_time=?,images=?,video=?,
                        expires_at=?,status='PENDING',reason='',pinned=false,recommended=false,updated_at=now(),version=version+1
                    WHERE id=? AND owner_id=? AND version=? AND status<>'DELETED'
                    """).params(category,form.cityCode(),title,body,budget,work,images.toArray(String[]::new),video,until,
                            id,me,form.version()).update();
            if (rows!=1) throw CHANGED.failure();
        }
        record(me,key,"SAVE",form,id);
        return read.find(me,id,true,false);
    }

    Comment comment(Actor actor,Reply form,UUID key) {
        UUID me=lock(actor,true).id();
        UUID previous=previous(me,key,"COMMENT",form);
        Post post=read.find(me,form.postId(),false,true);
        if (previous!=null) return read.reply(me,previous);
        String body=text(form.body(),500,true);
        review(body);
        UUID recipient=post.author().userId();
        if (form.parentId()!=null) {
            var parent=read.reply(me,form.parentId());
            require(form.postId().equals(parent.postId()));
            recipient=parent.author().userId();
        }
        UUID id=UUID.randomUUID();
        db.sql("INSERT INTO circle_comment(id,post_id,owner_id,body,parent_id) VALUES(?,?,?,?,?)")
                .params(id,form.postId(),me,body,form.parentId()).update();
        record(me,key,"COMMENT",form,id);
        boolean reply=form.parentId()!=null;
        CircleInbox.notify(db,me,recipient,reply ? "REPLY" : "COMMENT",
                reply ? " 回复了你的评论" : " 评论了你的帖子",post.id());
        return read.reply(me,id);
    }

    void act(Actor actor,Action action) {
        String type=text(action.action(),12,true);
        UUID me=lock(actor,!Set.of("REPORT","CLOSE","DELETE","BLOCK").contains(type)).id();
        switch (type) {
            case "REPORT" -> report(me,action);
            case "CLOSE","DELETE" -> {
                require(action.id()!=null && action.version()!=null);
                String condition="CLOSE".equals(type) ? CircleReader.ACTIVE : "p.status<>'DELETED'";
                if (db.sql("""
                        UPDATE circle_post p SET status=?,pinned=false,recommended=false,updated_at=now(),version=version+1
                        WHERE p.id=? AND p.owner_id=? AND p.version=? AND
                        """+condition).params("CLOSE".equals(type) ? "CLOSED" : "DELETED",action.id(),me,action.version()).update()!=1)
                    throw CHANGED.failure();
            }
            case "LIKE","FAVORITE" -> {
                Post post=read.find(me,action.id(),false,true);
                if (edge(me,type,action.id(),action.value()) && type.equals("LIKE"))
                    CircleInbox.notify(db,me,post.author().userId(),type," 赞了你的帖子",post.id());
            }
            case "BLOCK","FOLLOW" -> {
                UUID target=action.userId();
                require(target!=null && !target.equals(me) && action.value()!=null);
                // 双向操作使用同一把事务锁。关注与任一方向的拉黑相遇时，拉黑优先。
                lockPair(me,target);
                if (action.value()) {
                    if (type.equals("BLOCK") && db.sql("""
                            SELECT EXISTS(SELECT FROM circle_edge WHERE owner_id=? AND target_id=? AND kind='BLOCK')
                            """).params(me,target).query(Boolean.class).single()) return;
                    read.member(me,target);
                    if (type.equals("BLOCK")) db.sql("""
                            DELETE FROM circle_edge WHERE kind='FOLLOW' AND
                              ((owner_id=? AND target_id=?) OR (target_id=? AND owner_id=?))
                            """).params(me,target,me,target).update();
                }
                boolean added=edge(me,type,target,action.value());
                if (added && type.equals("FOLLOW")) CircleInbox.notify(db,me,target,type," 关注了你",null);
                if (added && type.equals("BLOCK")) {
                    db.sql("""
                            DELETE FROM circle_notice WHERE kind='FOLLOW' AND
                               ((actor_id=? AND recipient_id=?) OR (actor_id=? AND recipient_id=?))
                            """).params(me,target,target,me).update();
                }
            }
            default -> throw new IllegalArgumentException("invalid action");
        }
    }

    void lockPair(UUID me,UUID target) {
        String pair=me.compareTo(target)<0 ? me+":"+target : target+":"+me;
        db.sql("SELECT pg_advisory_xact_lock(hashtextextended(?,0))").param(pair).query((r,n)->true).single();
    }

    private boolean edge(UUID me,String type,UUID target,Boolean value) {
        require(value!=null);
        if (value) {
            return db.sql("INSERT INTO circle_edge(owner_id,kind,target_id) VALUES(?,?,?) ON CONFLICT DO NOTHING")
                    .params(me,type,target).update()==1;
        } else {
            db.sql("DELETE FROM circle_edge WHERE owner_id=? AND kind=? AND target_id=?").params(me,type,target).update();
            if (type.equals("FOLLOW") || type.equals("LIKE")) db.sql(
                    "DELETE FROM circle_notice WHERE actor_id=? AND kind=? AND "+(type.equals("FOLLOW") ? "recipient_id=?" : "post_id=?"))
                    .params(me,type,target).update();
            return false;
        }
    }

    private record Evidence(UUID senderId,String body,String image) {}

    private void report(UUID me,Action action) {
        String reason=text(action.reason(),200,true);
        String type,excerpt;
        UUID target,postId=null;
        String image="";
        if (action.messageId()!=null) {
            if (!read.chatEnabled()) throw new ContentNotFoundException();
            var evidence=db.sql("""
                    SELECT sender_id,body,image FROM circle_message WHERE recipient_id=? AND id=?
                    """).params(me,action.messageId()).query(Evidence.class).optional().orElseThrow(ContentNotFoundException::new);
            type="MESSAGE"; target=evidence.senderId(); excerpt=evidence.body();
            image=evidence.image();
        } else if (action.commentId()!=null) {
            var reply=read.reply(me,action.commentId());
            postId=reply.postId();
            read.find(me,postId,false,false);
            type="COMMENT"; target=reply.author().userId(); excerpt=reply.body();
        } else if (action.id()!=null) {
            Post post=read.find(me,action.id(),false,false);
            type="POST"; target=post.author().userId(); postId=post.id(); excerpt=post.title()+" · "+post.body();
        } else {
            var profile=read.member(me,action.userId());
            type="USER"; target=profile.userId(); excerpt=profile.name();
        }
        require(!me.equals(target));
        if (db.sql("SELECT count(*) FROM circle_report WHERE reporter_id=? AND created_at>now()-interval '1 minute'")
                .param(me).query(Integer.class).single()>=10) throw FREQUENT.failure();
        db.sql("""
                INSERT INTO circle_report(id,reporter_id,target_id,target_type,post_id,comment_id,excerpt,reason,message_id,evidence_image)
                VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
                """).params(UUID.randomUUID(),me,target,type,postId,action.messageId()==null ? action.commentId() : null,
                        excerpt,reason,action.messageId(),image).update();
    }
}
