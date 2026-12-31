package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.Circle.require;
import static com.lowaltitude.inspection.content.application.CircleReader.*;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix="spring.datasource",name="url")
class CircleInbox {
    record Notice(UUID id,String kind,String body,UUID postId,OffsetDateTime createdAt,boolean read) {}
    record Message(UUID id,boolean mine,boolean read,String body,String image,OffsetDateTime createdAt) {}
    record ThreadView(Circle.Profile peer,Message last,int unread) {}
    record Inbox(List<Notice> notes,List<ThreadView> items,int page,int size,boolean hasMore,boolean threadsHasMore,
                 int unread,boolean canChat) {}
    record Chat(Circle.Profile peer,List<Message> items,int page,int size,boolean hasMore) {}
    record Mark(List<UUID> noteIds,List<UUID> messageIds) {}
    record Counts(int unread) {}
    record Send(UUID userId,String body,String image,boolean contactConfirmed) {}

    private static final String NOTICES = """
            FROM circle_notice n LEFT JOIN circle_profile a ON a.id=n.actor_id
            WHERE n.recipient_id=:me AND (n.actor_id IS NULL OR (%s))
            """.formatted(eligible("a"));
    private static final String MESSAGES = """
            FROM circle_message m JOIN circle_profile a ON a.id=m.sender_id
            WHERE m.recipient_id=:me AND m.read_at IS NULL AND %s
            """.formatted(eligible("a"));
    private static final String THREADS = """
            SELECT t.*, %s
            FROM (
                SELECT DISTINCT ON (peer_id) r.*,
                     count(*) FILTER (WHERE read_at IS NULL AND recipient_id=:me)
                       OVER (PARTITION BY peer_id) AS unseen
                FROM (SELECT m.*,CASE WHEN sender_id=:me THEN recipient_id ELSE sender_id END AS peer_id
                    FROM circle_message m WHERE sender_id=:me OR recipient_id=:me) r
                ORDER BY peer_id,created_at DESC,id DESC
            ) t JOIN circle_profile a ON a.id=t.peer_id
            WHERE %s
            ORDER BY t.created_at DESC,t.id DESC LIMIT :limit OFFSET :offset
            """.formatted(PROFILE_FIELDS,eligible("a"));

    private final JdbcClient db;
    private final CircleReader reader;

    CircleInbox(JdbcClient db,CircleReader reader) {
        this.db=db;
        this.reader=reader;
    }

    static int unread(JdbcClient db,UUID me,boolean chat) {
        if (GUEST.equals(me)) return 0;
        return db.sql("SELECT (SELECT count(*) "+NOTICES+" AND n.read_at IS NULL)"+
                        (chat ? "+(SELECT count(*) "+MESSAGES+")" : ""))
                .param("me",me).query(Integer.class).single();
    }

    static void notify(JdbcClient db,UUID actor,UUID recipient,String kind,String body,UUID post) {
        if (recipient.equals(actor)) return;
        db.sql("""
                INSERT INTO circle_notice(id,recipient_id,actor_id,kind,body,post_id)
                VALUES(?,?,?,?,?,?)
                """).params(UUID.randomUUID(),recipient,actor,kind,body,post).update();
    }

    static Message message(ResultSet r,UUID me) throws SQLException {
        return new Message(r.getObject("id",UUID.class),me.equals(r.getObject("sender_id",UUID.class)),
                r.getObject("read_at")!=null,r.getString("body"),r.getString("image"),r.getObject("created_at",OffsetDateTime.class));
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Inbox list(CircleIdentity.Actor actor,int page,int size) {
        int skip=offset(page,size);
        UUID me=reader.current(actor);
        // 姓名按当前公开范围展示。原帖撤回或失效后不产生可点击的死链。
        var notes=db.sql("""
                SELECT n.id,n.kind,n.created_at,n.read_at IS NOT NULL AS seen,
                    CASE WHEN n.actor_id IS NULL THEN n.body
                         ELSE (CASE WHEN a.public_confirmed THEN a.name ELSE '社区用户' END) || n.body END AS message,
                    (SELECT p.id %s WHERE p.id=n.post_id AND p.status<>'DELETED'
                       AND (p.owner_id=:me OR (%s))) AS visible_post
                """.formatted(POST_FROM,PUBLIC)+NOTICES+
                " ORDER BY n.created_at DESC,n.id LIMIT :limit OFFSET :offset")
                .param("me",me).param("limit",size+1).param("offset",skip)
                .query((r,n)->new Notice(r.getObject("id",UUID.class),r.getString("kind"),r.getString("message"),
                        r.getObject("visible_post",UUID.class),r.getObject("created_at",OffsetDateTime.class),r.getBoolean("seen"))).list();
        List<ThreadView> peers=reader.chatEnabled() ? db.sql(THREADS).param("me",me).param("limit",size+1).param("offset",skip)
                .query((r,n)->new ThreadView(profile(r,me),message(r,me),r.getInt("unseen"))).list() : List.of();
        return new Inbox(notes.subList(0,Math.min(size,notes.size())),peers.subList(0,Math.min(size,peers.size())),
                page,size,notes.size()>size,peers.size()>size,unread(db,me,reader.chatEnabled()),reader.chatEnabled());
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Chat chat(CircleIdentity.Actor actor,UUID peer,int page,int size) {
        if (!reader.chatEnabled()) throw new ContentNotFoundException();
        UUID me=reader.current(actor);
        require(!me.equals(peer));
        Circle.Profile target=reader.member(me,peer);
        var rows=db.sql("""
                SELECT * FROM circle_message
                WHERE (sender_id=:me AND recipient_id=:peer) OR (recipient_id=:me AND sender_id=:peer)
                ORDER BY created_at DESC,id DESC LIMIT :limit OFFSET :offset
                """).param("me",me).param("peer",peer).param("limit",size+1).param("offset",offset(page,size))
                .query((r,n)->message(r,me)).list();
        var items=new ArrayList<>(rows.subList(0,Math.min(size,rows.size())));
        Collections.reverse(items);
        return new Chat(target,items,page,size,rows.size()>size);
    }

    @Transactional
    Counts mark(CircleIdentity.Actor actor,Mark mark) {
        var notes=valid(mark.noteIds());
        var messages=valid(mark.messageIds());
        require(!notes.isEmpty() || !messages.isEmpty());
        if (!messages.isEmpty() && !reader.chatEnabled()) throw new ContentNotFoundException();
        UUID me=reader.current(actor);
        // 只更新调用者收到且可见的消息。客户端未展示的 ID 不会被全部已读误伤。
        if (!notes.isEmpty()) db.sql("UPDATE circle_notice SET read_at=now() WHERE id IN (SELECT n.id "+
                NOTICES+" AND n.read_at IS NULL AND n.id IN (:ids))").param("me",me).param("ids",notes).update();
        if (!messages.isEmpty()) db.sql("UPDATE circle_message SET read_at=now() WHERE id IN (SELECT m.id "+
                MESSAGES+" AND m.id IN (:ids))").param("me",me).param("ids",messages).update();
        return new Counts(unread(db,me,reader.chatEnabled()));
    }

    private static List<UUID> valid(List<UUID> ids) {
        if (ids==null) return List.of();
        require(ids.size()<=200 && ids.stream().noneMatch(java.util.Objects::isNull));
        return ids;
    }
}
