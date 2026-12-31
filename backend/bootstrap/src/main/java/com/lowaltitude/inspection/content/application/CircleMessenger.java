package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.Circle.require;
import static com.lowaltitude.inspection.content.application.CircleWriter.text;

import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix="spring.datasource",name="url")
class CircleMessenger {
    private final JdbcClient db;
    private final CircleReader reader;
    private final CircleWriter writer;
    private final CircleMedia media;
    private final ContentTextFilter filter;

    CircleMessenger(JdbcClient db,CircleReader reader,CircleWriter writer,CircleMedia media,ContentTextFilter filter) {
        this.db=db;
        this.reader=reader;
        this.writer=writer;
        this.media=media;
        this.filter=filter;
    }

    @Transactional
    CircleInbox.Message send(CircleIdentity.Actor actor,CircleInbox.Send input,UUID key) {
        if (!reader.chatEnabled()) throw new ContentNotFoundException();
        UUID peer=input.userId();
        require(peer!=null && key!=null);
        String body=text(input.body(),input.contactConfirmed() ? 100 : 1000,false);
        String image=text(input.image(),100,false);
        require(!body.isEmpty() || !image.isEmpty());
        if (input.contactConfirmed()) {
            require(!body.isEmpty() && image.isEmpty());
            if (filter.blocks(body)) throw new ContentException(ContentException.Error.COMMENT_BLOCKED);
        } else writer.review(body);
        var owner=writer.lock(actor,false);
        UUID me=owner.id();
        if (owner.banned()) throw CircleGate.Error.BANNED.failure();
        require(!peer.equals(me));
        // 与拉黑/解除使用同一对身份的事务锁。等待之后重查会话对方是否仍可接收。
        writer.lockPair(me,peer);
        reader.member(me,peer);
        var previous=db.sql("SELECT * FROM circle_message WHERE sender_id=? AND request_id=?")
                .params(me,key).query((r,n)-> {
                    var message=CircleInbox.message(r,me);
                    if (!peer.equals(r.getObject("recipient_id")) || !message.body().equals(body)
                            || !message.image().equals(image) || input.contactConfirmed()!=r.getBoolean("contact_confirmed"))
                        throw new ContentException(ContentException.Error.IDEMPOTENCY_CONFLICT);
                    return message;
                }).optional();
        if (previous.isPresent()) return previous.get();
        if (db.sql("""
                SELECT count(*) FROM circle_message WHERE sender_id=? AND created_at>now()-interval '1 minute'
                """).param(me).query(Integer.class).single()>=30) throw CircleGate.Error.FREQUENT.failure();
        if (!image.isEmpty()) media.checkPrivate(actor,image);
        return db.sql("""
                INSERT INTO circle_message(id,sender_id,recipient_id,body,image,request_id,contact_confirmed)
                VALUES(?,?,?,?,?,?,?) RETURNING *
                """).params(UUID.randomUUID(),me,peer,body,image,key,input.contactConfirmed())
                .query((r,n)->CircleInbox.message(r,me)).single();
    }
}
