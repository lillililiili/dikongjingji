package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.ContentSocial.*;

import java.util.HashSet;
import java.util.List;
import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class ContentSocialNotifications {
    // ID 仅供去重；每次读写均按令牌账号和有效事件重新核权。同类点赞撤销后重试不重复提醒。
    private static final String EVENTS = """
            SELECT md5(concat_ws(':',e.recipient_id,e.event_type,e.source_id,e.actor_id))::uuid AS id,
                   coalesce(nullif(trim(p.nickname),''),'社区用户') || e.label AS title,
                   a.title AS body,e.created_at,a.id AS article_id,a.city_code,
                   CASE WHEN a.kind='VIDEO' THEN 'VIDEO' ELSE 'KNOWLEDGE' END AS kind
            FROM content_social_events e
            JOIN content_article a ON a.id=e.article_id
            LEFT JOIN content_user_profile p ON p.account_id=e.actor_id
            WHERE e.recipient_id=:viewer AND e.actor_id<>:viewer
              AND NOT EXISTS(SELECT 1 FROM content_social_hide h WHERE h.article_id=a.id AND h.account_id=:viewer)
              AND
            """ + VISIBLE.replace(":city","a.city_code");
    private static final String INBOX = """
            SELECT e.*,r.notice_id IS NOT NULL AS read
            FROM (%s) e LEFT JOIN content_social_read r ON r.account_id=:viewer AND r.notice_id=e.id
            """.formatted(EVENTS);

    private final JdbcClient db;

    ContentSocialNotifications(JdbcClient db) {
        this.db = db;
    }

    private record Counts(long total, long unread) {}

    private Counts counts(UUID viewer) {
        return db.sql("SELECT count(*) AS total,count(*) FILTER (WHERE NOT read) AS unread FROM (" + INBOX + ") i")
                .param("viewer",viewer).query(Counts.class).single();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Inbox list(UUID viewer, int page, int size) {
        long start = offset(page,size);
        Counts counts = counts(viewer);
        var items = db.sql(INBOX + " ORDER BY e.created_at DESC,e.id DESC LIMIT :size OFFSET :start")
                .param("viewer",viewer).param("size",size).param("start",start).query(Notice.class).list();
        return new Inbox(items,counts.total,counts.unread,start + items.size() < counts.total);
    }

    @Transactional
    public Unread read(UUID viewer, List<UUID> ids) {
        require(ids != null && !ids.isEmpty() && ids.size() <= 100);
        var unique = new HashSet<>(ids);
        require(!unique.contains(null));
        // 一次只写入用户已看到的 ID。若包含不可见或归属别人的 ID，则整批拒绝。
        var eligible = db.sql("SELECT id FROM (" + EVENTS + ") e WHERE id IN (:ids)")
                .param("viewer",viewer).param("ids",unique).query(UUID.class).list();
        if (eligible.size() != unique.size()) throw new ContentNotFoundException();
        db.sql("""
                INSERT INTO content_social_read(account_id,notice_id)
                SELECT :viewer,id FROM (SELECT unnest(ARRAY[:ids]::uuid[]) AS id) n ORDER BY id
                ON CONFLICT DO NOTHING
                """).param("viewer",viewer).param("ids",eligible).update();
        return new Unread(counts(viewer).unread);
    }
}
