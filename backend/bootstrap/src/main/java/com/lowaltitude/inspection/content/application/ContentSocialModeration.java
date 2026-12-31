package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.ContentSocial.*;

import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class ContentSocialModeration {
    private static final String ROWS = """
            SELECT 'c:' || c.id AS id,'COMMENT' AS type,c.article_id,c.id AS comment_id,c.created_at,
                   false AS closed,NULL::varchar AS reason
            FROM content_social_comment c
            UNION ALL
            SELECT 'r:' || r.id,'REPORT',r.article_id,r.comment_id,r.created_at,r.closed,r.reason
            FROM content_social_report r
            """;
    private static final String DETAIL = """
            SELECT w.id,w.type,w.article_id,CASE WHEN a.kind='VIDEO' THEN 'VIDEO' ELSE 'KNOWLEDGE' END AS kind,
                   a.author_kind,a.title,w.comment_id,c.body,w.created_at,coalesce(c.hidden,false) AS hidden,w.closed,w.reason,
                   coalesce(c.version,0) + CASE WHEN w.closed THEN 1 ELSE 0 END AS version,
                   coalesce(t.enabled,true) AS enabled,coalesce(t.version,0) AS thread_version
            FROM (%s) w JOIN content_article a ON a.id=w.article_id
            LEFT JOIN content_social_comment c ON c.id=w.comment_id
            LEFT JOIN content_social_thread t ON t.article_id=w.article_id
            """.formatted(ROWS);
    private final JdbcClient db;

    ContentSocialModeration(JdbcClient db) {
        this.db = db;
    }

    private static final String FILTERED = """
            FROM (%s) d
            WHERE (:tab='' OR (:tab='pending' AND type='REPORT' AND NOT closed)
                   OR (:tab='comments' AND type='COMMENT') OR (:tab='closed' AND type='REPORT' AND closed))
              AND (:subject='' OR (:subject='comment' AND comment_id IS NOT NULL)
                   OR (:subject='work' AND comment_id IS NULL)
                   OR (:subject='visible' AND comment_id IS NOT NULL AND NOT hidden)
                   OR (:subject='hidden' AND hidden))
              AND (:term='' OR strpos(lower(concat_ws(' ',title,body,reason,
                   CASE reason WHEN 'AD_SPAM' THEN '广告营销' WHEN 'ABUSE' THEN '攻击辱骂'
                     WHEN 'ILLEGAL' THEN '违法违规' WHEN 'OTHER' THEN '其他' END)),lower(:term))>0)
            """.formatted(DETAIL);

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Queue list(int page, int size, String tab, String keyword, String subject) {
        long start = offset(page,size);
        require(java.util.Set.of("","pending","comments","closed").contains(tab)
                && java.util.Set.of("","visible","hidden","comment","work").contains(subject)
                && keyword.codePointCount(0,keyword.length()) <= 80);
        var params = java.util.Map.of("tab",tab,"subject",subject,"term",keyword.strip());
        var total = db.sql("SELECT count(*) " + FILTERED).params(params).query(Long.class).single();
        var pending = db.sql("SELECT count(*) FROM content_social_report WHERE NOT closed").query(Long.class).single();
        var items = db.sql("SELECT * " + FILTERED + """
                ORDER BY (type='REPORT' AND NOT closed) DESC,created_at DESC,id DESC LIMIT :size OFFSET :start
                """).params(params).param("size",size).param("start",start).query(Entry.class).list();
        return new Queue(items,total,pending,start + items.size() < total);
    }

    @Transactional
    public void moderate(UUID operator, Action request) {
        require(request.id() != null && request.id().matches("[cr]:[a-f0-9-]{36}") && request.action() != null
                && request.version() != null && request.version() >= 0);
        UUID article = db.sql("SELECT a.id FROM content_article a JOIN (" + ROWS
                + ") w ON w.article_id=a.id WHERE w.id=? FOR UPDATE OF a").param(request.id())
                .query(UUID.class).optional().orElseThrow(ContentNotFoundException::new);
        // 同一作品全部治理操作以作品行为序列化点，等待锁后取最新版本。
        Entry row = db.sql(DETAIL + " WHERE w.id=?").param(request.id()).query(Entry.class).single();
        switch (request.action()) {
            case "close" -> {
                require("REPORT".equals(row.type()) && !row.closed() && row.version() == request.version());
                db.sql("UPDATE content_social_report SET closed=true WHERE id=?")
                        .param(UUID.fromString(request.id().substring(2))).update();
            }
            case "hide", "restore" -> {
                boolean hide = "hide".equals(request.action());
                require(row.commentId() != null && row.hidden() != hide && row.version() == request.version());
                db.sql("UPDATE content_social_comment SET hidden=?,version=version+1 WHERE id=?")
                        .params(hide,row.commentId()).update();
            }
            case "disable-comments", "enable-comments" -> {
                boolean enabled = "enable-comments".equals(request.action());
                require(!"VIDEO".equals(row.kind()) && row.enabled() != enabled && row.threadVersion() == request.version());
                db.sql("""
                        INSERT INTO content_social_thread(article_id,enabled,version) VALUES(?,?,1)
                        ON CONFLICT(article_id) DO UPDATE SET enabled=excluded.enabled,version=content_social_thread.version+1
                        """).params(article,enabled).update();
            }
            default -> throw new IllegalArgumentException("Unknown moderation action");
        }
        db.sql("""
                INSERT INTO content_social_audit(operator_id,target,article_id,action,previous_version) VALUES(?,?,?,?,?)
                """).params(operator,request.id(),article,request.action(),request.version()).update();
    }
}
