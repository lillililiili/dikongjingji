package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.ContentSocial.*;
import static com.lowaltitude.inspection.content.application.ContentException.Error.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class ContentSocialService {
    private static final String LIKES = """
            CASE WHEN a.kind='VIDEO' THEN (SELECT count(*) FROM content_video_like WHERE video_id=a.id)
            ELSE (SELECT count(*) FROM content_knowledge_like WHERE article_id=a.id) END
            """;
    private static final String HIDDEN = """
            EXISTS(SELECT 1 FROM content_social_hide h WHERE h.article_id=a.id AND h.account_id=:viewer)
            """;
    private static final String FOLLOWING = """
            EXISTS(SELECT 1 FROM content_social_follow f WHERE f.owner_id=a.author_account_id AND f.account_id=:viewer)
            """;
    private static final String STATS = """
            SELECT a.id,(%s) AS likes,
                (SELECT count(*) FROM content_knowledge_read WHERE article_id=a.id
                    AND last_read_at >= now() - interval '7 days') AS readers,
                CASE WHEN a.kind='VIDEO' THEN (SELECT count(*) FROM content_video_comment
                     WHERE video_id=a.id AND status='VISIBLE')
                     ELSE (SELECT count(*) FROM content_social_visible_comment WHERE article_id=a.id) END AS comments,
                %s AS hidden,p.public_id,a.author_account_id=:viewer AS mine,%s AS following
            FROM content_article a LEFT JOIN content_social_author p ON p.account_id=a.author_account_id
            WHERE a.id IN (:ids) AND %s
            """.formatted(LIKES,HIDDEN,FOLLOWING,VISIBLE);
    private static final String COMMENTS = """
            SELECT c.id AS comment_id,c.article_id,coalesce(nullif(trim(p.nickname),''),'社区用户') AS author_name,
                   p.avatar_url,coalesce(c.account_id=:viewer,false) AS mine,c.by_author,c.body AS text,c.created_at,
                   c.parent_id,CASE WHEN c.parent_id IS NOT NULL THEN
                      coalesce(nullif(trim(q.nickname),''),'社区用户') END AS reply_to,
                   EXISTS(SELECT 1 FROM content_social_like l WHERE l.comment_id=c.id AND l.account_id=:viewer) AS liked,
                   (SELECT count(*) FROM content_social_like l WHERE l.comment_id=c.id) AS like_count
            FROM content_social_visible_comment c
            LEFT JOIN content_user_profile p ON p.account_id=c.account_id
            LEFT JOIN content_social_comment parent ON parent.id=c.parent_id
            LEFT JOIN content_user_profile q ON q.account_id=parent.account_id
            WHERE c.article_id=:article
            """;
    private final JdbcClient db;
    private final ContentTextFilter filter;

    ContentSocialService(JdbcClient db, ContentTextFilter filter) {
        this.db = db;
        this.filter = filter;
    }

    private record Target(UUID owner, String kind, boolean enabled, boolean hidden) {
        boolean readable() { return !"VIDEO".equals(kind) && enabled && !hidden; }
    }

    private Target target(UUID viewer, UUID article, String city, boolean lock) {
        require(article != null);
        String sql = """
                SELECT a.author_account_id AS owner,a.kind,
                    NOT EXISTS(SELECT 1 FROM content_social_thread t WHERE t.article_id=a.id AND NOT t.enabled) AS enabled,
                    %s AS hidden
                FROM content_article a WHERE a.id=:article AND %s
                """.formatted(HIDDEN,VISIBLE) + (lock ? " FOR SHARE OF a" : "");
        return db.sql(sql).param("article",article).param("viewer",viewer)
                .param("city",ContentReadService.requireCity(city)).query(Target.class)
                .optional().orElseThrow(ContentNotFoundException::new);
    }

    Totals stats(UUID viewer, List<UUID> ids, String city) {
        require(ids != null && !ids.isEmpty() && ids.size() <= 100 && ids.stream().noneMatch(java.util.Objects::isNull));
        Map<UUID, Stats> result = new LinkedHashMap<>();
        db.sql(STATS).param("ids",ids).param("viewer",viewer).param("city",ContentReadService.requireCity(city))
                .query((rs,n) -> result.put(rs.getObject("id",UUID.class),
                        new Stats(rs.getLong("likes"),rs.getLong("readers"),rs.getLong("comments"),
                                rs.getBoolean("hidden"),rs.getObject("public_id",UUID.class),
                                rs.getBoolean("mine"),rs.getBoolean("following")))).list();
        return new Totals(result);
    }

    private record Profile(UUID publicId, String name, String avatarUrl, String bio, boolean following, long fans, long follows) {}
    private record Aggregate(long total,long likes) {}

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Author author(UUID viewer, UUID article, String cityCode, int page) {
        long start = offset(page,18);
        String city = ContentReadService.requireCity(cityCode);
        var post = target(viewer,article,city,false);
        if (post.owner == null || post.hidden) throw new ContentNotFoundException();
        var user = db.sql("""
                SELECT s.public_id,coalesce(nullif(trim(p.nickname),''),a.author_name) AS name,p.avatar_url,p.bio,
                       %s AS following,
                       (SELECT count(*) FROM content_social_follow WHERE owner_id=s.account_id) AS fans,
                       (SELECT count(*) FROM content_social_follow WHERE account_id=s.account_id) +
                       (SELECT count(*) FROM content_follow WHERE account_id=s.account_id) AS follows
                FROM content_article a JOIN content_social_author s ON s.account_id=a.author_account_id
                LEFT JOIN content_user_profile p ON p.account_id=s.account_id WHERE a.id=:article
                """.formatted(FOLLOWING)).param("article",article).param("viewer",viewer).query(Profile.class).single();
        String works = """
                SELECT a.id AS article_id,a.kind,a.title,a.cover_url,a.city_code,a.published_at,(%s) AS likes
                FROM content_article a WHERE a.author_account_id=:owner AND NOT %s AND %s
                """.formatted(LIKES,HIDDEN,VISIBLE);
        var count = db.sql("SELECT count(*) AS total,coalesce(sum(likes),0) AS likes FROM (" + works + ") w")
                .param("owner",post.owner).param("city",city).param("viewer",viewer).query(Aggregate.class).single();
        var items = db.sql(works + " ORDER BY a.published_at DESC,a.id DESC LIMIT 18 OFFSET :start")
                .param("owner",post.owner).param("city",city).param("viewer",viewer).param("start",start)
                .query(Work.class).list();
        return new Author(user.publicId,user.name,user.avatarUrl,user.bio,post.owner.equals(viewer),user.following,
                user.fans,user.follows,count.likes,items,count.total,start + items.size() < count.total);
    }

    @Transactional
    public Author follow(UUID viewer, Follow input) {
        require(input.following() != null);
        var post = target(viewer,input.articleId(),input.cityCode(),true);
        if (post.owner == null || post.hidden) throw new ContentNotFoundException();
        require(!post.owner.equals(viewer));
        if (input.following()) {
            db.sql("INSERT INTO content_social_follow(account_id,owner_id,article_id) VALUES(?,?,?) ON CONFLICT DO NOTHING")
                    .params(viewer,post.owner,input.articleId()).update();
        } else {
            db.sql("DELETE FROM content_social_follow WHERE account_id=? AND owner_id=?").params(viewer,post.owner).update();
        }
        return author(viewer,input.articleId(),input.cityCode(),1);
    }

    @Transactional
    public boolean hide(UUID viewer, Hide input) {
        require(input.hidden() != null);
        target(viewer,input.articleId(),input.cityCode(),true);
        db.sql(input.hidden() ? "INSERT INTO content_social_hide(account_id,article_id) VALUES(?,?) ON CONFLICT DO NOTHING"
                : "DELETE FROM content_social_hide WHERE account_id=? AND article_id=?").params(viewer,input.articleId()).update();
        return input.hidden();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Comments comments(UUID viewer, UUID article, String city, int page) {
        long start = offset(page,20);
        var post = target(viewer,article,city,false);
        if (!post.readable()) return new Comments(List.of(),0,false,false);
        long total = db.sql("SELECT count(*) FROM content_social_visible_comment WHERE article_id=?")
                .param(article).query(Long.class).single();
        var items = db.sql(COMMENTS + " ORDER BY c.created_at DESC,c.id DESC LIMIT 20 OFFSET :start")
                .param("article",article).param("viewer",viewer).param("start",start).query(Comment.class).list();
        return new Comments(items,total,start + items.size() < total,true);
    }

    private Comment comment(UUID viewer, UUID article, UUID comment) {
        return db.sql(COMMENTS + " AND c.id=:comment").param("article",article).param("viewer",viewer)
                .param("comment",comment).query(Comment.class).optional().orElseThrow(ContentNotFoundException::new);
    }

    private record Prior(UUID id, UUID articleId, UUID parentId, String body) {}

    @Transactional
    public Comment post(UUID viewer, Post input) {
        require(input.key() != null && input.text() != null);
        String text = input.text().strip().replaceAll("\\s+"," ");
        require(!text.isBlank() && text.codePointCount(0,text.length()) <= 300);
        // 与同时发出的幂等重试、同账号限频串行，锁定作品直到写入完成。
        db.sql("SELECT id FROM identity_user WHERE id=? FOR NO KEY UPDATE").param(viewer).query(UUID.class).single();
        var post = target(viewer,input.articleId(),input.cityCode(),true);
        if (!post.readable()) throw new ContentNotFoundException();
        var prior = db.sql("SELECT id,article_id,parent_id,body FROM content_social_comment WHERE account_id=? AND client_key=?")
                .params(viewer,input.key()).query(Prior.class).optional();
        if (prior.isPresent()) {
            var old = prior.get();
            if (!old.articleId.equals(input.articleId()) || !old.body.equals(text)
                    || !java.util.Objects.equals(input.parentId(),old.parentId)) throw new ContentException(IDEMPOTENCY_CONFLICT);
            return comment(viewer,input.articleId(),old.id);
        }
        if (input.parentId() != null) comment(viewer,input.articleId(),input.parentId());
        if (filter.blocks(text)) throw new ContentException(COMMENT_BLOCKED);
        long recent = db.sql("SELECT count(*) FROM content_social_comment WHERE account_id=? AND created_at>=now()-interval '1 minute'")
                .param(viewer).query(Long.class).single();
        if (recent >= ContentVideoService.COMMENT_LIMIT) throw new ContentException(COMMENT_TOO_FREQUENT);
        var id = db.sql("""
                INSERT INTO content_social_comment(article_id,account_id,body,parent_id,client_key,by_author)
                VALUES(?,?,?,?,?,?) RETURNING id
                """).params(input.articleId(),viewer,text,input.parentId(),input.key(),viewer.equals(post.owner))
                .query(UUID.class).single();
        return comment(viewer,input.articleId(),id);
    }

    @Transactional
    public Reaction like(UUID viewer, Like input) {
        require(input.commentId() != null && input.liked() != null);
        if (!target(viewer,input.articleId(),input.cityCode(),true).readable()) throw new ContentNotFoundException();
        comment(viewer,input.articleId(),input.commentId());
        db.sql(input.liked() ? "INSERT INTO content_social_like(comment_id,account_id) VALUES(?,?) ON CONFLICT DO NOTHING"
                : "DELETE FROM content_social_like WHERE comment_id=? AND account_id=?")
                .params(input.commentId(),viewer).update();
        var state = comment(viewer,input.articleId(),input.commentId());
        return new Reaction(state.liked(),state.likeCount());
    }

    @Transactional
    public String report(UUID viewer, Report input) {
        require(input.reason() != null && Set.of("AD_SPAM","ABUSE","ILLEGAL","OTHER").contains(input.reason()));
        var target = target(viewer,input.articleId(),input.cityCode(),true);
        if (input.commentId() != null) {
            if (!target.readable()) throw new ContentNotFoundException();
            comment(viewer,input.articleId(),input.commentId());
        }
        db.sql("""
                INSERT INTO content_social_report(article_id,account_id,comment_id,reason) VALUES(?,?,?,?)
                ON CONFLICT DO NOTHING
                """).params(input.articleId(),viewer,input.commentId(),input.reason()).update();
        return db.sql("""
                SELECT reason FROM content_social_report WHERE article_id=? AND account_id=? AND comment_id IS NOT DISTINCT FROM ?
                """).params(input.articleId(),viewer,input.commentId()).query(String.class).single();
    }
}
