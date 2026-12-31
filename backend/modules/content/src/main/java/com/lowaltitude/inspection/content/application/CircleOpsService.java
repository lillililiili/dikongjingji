package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.CircleOpsViews.*;

import com.lowaltitude.inspection.content.application.ops.ContentOpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
class CircleOpsService {
    private static final Set<String> POST_STATES = Set.of("", "PENDING", "PUBLISHED", "REJECTED",
            "HIDDEN", "EXPIRED", "CLOSED", "PIN", "RECOMMEND");
    private static final String POSTS = """
            SELECT p.id, p.title, p.body, p.category, c.label AS category_name,
                   CASE WHEN p.city_code='ALL' THEN '全国' ELSE city.city_name END AS city_name,
                   u.name AS author, p.created_at, p.pinned, p.recommended, p.version, p.reason,
                   p.work_time, p.budget, p.expires_at, p.images, p.video,
                   CASE WHEN p.status IN ('PENDING','PUBLISHED') AND p.expires_at <= now()
                        THEN 'EXPIRED' ELSE p.status END AS state
              FROM circle_post p JOIN circle_category c ON c.code=p.category
              JOIN circle_profile u ON u.id=p.owner_id
              LEFT JOIN platform_city city ON city.city_code=p.city_code
             WHERE p.status <> 'DELETED'
            """;
    private static final String POST_FIELDS = """
            SELECT p.*, (SELECT count(*) FROM circle_comment x WHERE x.post_id=p.id) AS comments
            """;
    private static final String POST_SEARCH = """
             FROM (%s) p WHERE (:category='' OR p.category=:category)
               AND (:status='' OR p.state=:status OR (p.state='PUBLISHED' AND
                    ((:status='PIN' AND p.pinned) OR (:status='RECOMMEND' AND p.recommended))))
               AND strpos(lower(concat_ws(' ', p.title, p.body, p.city_name, p.author)), lower(:q)) > 0
            """.formatted(POSTS);
    private static final String REPORT_SEARCH = """
             FROM circle_report r JOIN circle_profile reporter ON r.reporter_id=reporter.id
             JOIN circle_profile u ON r.target_id=u.id
             LEFT JOIN circle_comment cm ON r.comment_id=cm.id AND cm.post_id=r.post_id AND cm.owner_id=r.target_id
             LEFT JOIN circle_post p ON r.post_id=p.id AND p.status <> 'DELETED'
             WHERE (:status='' OR r.status=:status)
               AND strpos(lower(concat_ws(' ', reporter.name, u.name, r.reason,
                     CASE WHEN r.target_type<>'MESSAGE' OR r.status='OPEN' THEN r.excerpt END)), lower(:q)) > 0
            """;
    private static final String USER_SEARCH = """
             FROM circle_profile u LEFT JOIN platform_city city ON city.city_code=u.city_code
             WHERE (:status='' OR u.banned=(:status='BANNED'))
               AND strpos(lower(concat_ws(' ', u.name, u.bio, city.city_name)), lower(:q)) > 0
            """;
    private final JdbcClient db;

    CircleOpsService(JdbcClient db) {
        this.db = db;
    }

    private static void checkPage(int page, int size) {
        if (page < 1 || size < 1 || size > 50) throw new IllegalArgumentException("page");
    }

    Pending pending() {
        return db.sql("""
                SELECT (SELECT count(*) FROM circle_post WHERE status='PENDING'
                          AND (expires_at IS NULL OR expires_at>now())) AS circle_reviews,
                       (SELECT count(*) FROM circle_report WHERE status='OPEN') AS circle_reports
                """).query(Pending.class).single();
    }

    Queue queue(String tab, String status, String category, String keyword, int page, int size) {
        checkPage(page, size);
        List<Category> categories = db.sql("""
                SELECT c.code, c.label, c.enabled, c.version,
                    (SELECT count(*) FROM circle_post p WHERE p.category=c.code AND p.status <> 'DELETED') AS posts
                FROM circle_category c ORDER BY c.sort_order, c.code
                """).query(Category.class).list();
        if (keyword.length() > 80 || !category.isEmpty() && (!"posts".equals(tab)
                || categories.stream().noneMatch(c -> c.code().equals(category)))) {
            throw new IllegalArgumentException("filters");
        }
        Pending counts = pending();
        long offset = (long)(page - 1) * size;
        if (tab.equals("categories") && status.isEmpty() && keyword.isEmpty()) {
            return new Queue(categories.stream().skip(offset).limit(size).toList(), page, size,
                    categories.size(), offset + size < categories.size(), categories, counts.circleReviews(), counts.circleReports());
        }
        String fields;
        String from;
        String order;
        RowMapper<?> mapper;
        if (tab.equals("posts") && POST_STATES.contains(status)) {
            fields = POST_FIELDS;
            from = POST_SEARCH;
            order = "p.state='PENDING' DESC, p.created_at DESC, p.id";
            mapper = (rs, index) -> post(rs, false);
        } else if (tab.equals("reports") && Set.of("", "OPEN", "CLOSED").contains(status)) {
            fields = """
                    SELECT r.id, reporter.name AS reporter, u.id AS target, u.name, u.banned, u.version AS target_version,
                           r.target_type, p.id AS post_id, cm.id AS comment_id, cm.hidden, cm.version AS comment_version,
                           CASE WHEN r.target_type='MESSAGE' AND r.status<>'OPEN' THEN '' ELSE r.excerpt END AS excerpt,
                           CASE WHEN r.target_type='MESSAGE' AND r.status='OPEN' THEN r.evidence_image ELSE '' END AS image,
                           r.reason, r.status, r.created_at, r.resolution, r.version
                    """;
            from = REPORT_SEARCH;
            order = "r.status='OPEN' DESC, r.created_at DESC, r.id";
            mapper = (rs, index) -> new Report(rs.getObject("id", UUID.class), rs.getString("reporter"),
                    new Author(rs.getObject("target", UUID.class), rs.getString("name"), rs.getBoolean("banned"),
                            rs.getInt("target_version")), rs.getString("target_type"), rs.getObject("post_id", UUID.class),
                    rs.getObject("comment_id", UUID.class), rs.getObject("hidden", Boolean.class),
                    rs.getObject("comment_version", Integer.class), rs.getString("excerpt"), rs.getString("image"), rs.getString("reason"),
                    rs.getString("status"), rs.getObject("created_at", OffsetDateTime.class),
                    rs.getString("resolution"), rs.getInt("version"));
        } else if (tab.equals("users") && Set.of("", "NORMAL", "BANNED").contains(status)) {
            fields = "SELECT u.id, u.name, city.city_name, u.bio, u.banned, u.ban_reason, u.version, "
                    + CircleIdentitySql.certified("u") + " AS verified ";
            from = USER_SEARCH;
            order = "u.banned DESC, u.updated_at DESC, u.id";
            mapper = (rs, index) -> new User(rs.getObject("id", UUID.class), rs.getString("name"),
                    rs.getString("city_name"), rs.getString("bio"), rs.getBoolean("verified"),
                    rs.getBoolean("banned"), rs.getString("ban_reason"),
                    rs.getInt("version"));
        } else throw new IllegalArgumentException("filters");
        Map<String,Object> params = Map.of("q", keyword.strip(), "category", category, "status", status);
        long total = db.sql("SELECT count(*) " + from).params(params).query(Long.class).single();
        var rows = db.sql(fields + from + " ORDER BY " + order + " LIMIT :size OFFSET :offset")
                .params(params).param("size", size).param("offset", offset).query(mapper).list();
        return new Queue(rows, page, size, total, offset + size < total, categories, counts.circleReviews(), counts.circleReports());
    }

    Detail detail(UUID id, int page, int size) {
        checkPage(page, size);
        var item = db.sql(POST_FIELDS + " FROM (" + POSTS + ") p WHERE p.id=:id")
                .param("id", id).query((rs, index) -> post(rs, true)).optional()
                .orElseThrow(() -> new OpsException(ContentOpsError.NOT_FOUND));
        long offset = (long)(page - 1) * size;
        var comments = db.sql("""
                SELECT c.id, u.name AS author, c.body, c.created_at, c.hidden, c.version
                  FROM circle_comment c JOIN circle_profile u ON c.owner_id=u.id
                 WHERE c.post_id=:id ORDER BY c.created_at, c.id LIMIT :size OFFSET :offset
                """).param("id", id).param("size", size).param("offset", offset).query(Comment.class).list();
        var history = db.sql("""
                SELECT actor_name, action, reason, created_at, version FROM circle_ops_change
                WHERE target_id=:id AND action IN ('APPROVE','REJECT','HIDE','PIN','RECOMMEND')
                ORDER BY created_at DESC, version DESC LIMIT 30
                """).param("id", id.toString()).query(Change.class).list();
        return new Detail(item, comments, page, size, item.comments(), offset + size < item.comments(), history);
    }

    private static Post post(ResultSet rs, boolean detail) throws SQLException {
        var images = detail ? rs.getArray("images") : null;
        return new Post(rs.getObject("id", UUID.class), rs.getString("title"), rs.getString("category"),
                rs.getString("category_name"), rs.getString("city_name"), rs.getString("author"), rs.getString("state"),
                rs.getObject("created_at", OffsetDateTime.class), rs.getBoolean("pinned"), rs.getBoolean("recommended"),
                rs.getInt("version"), rs.getLong("comments"), detail ? rs.getString("body") : null,
                detail ? rs.getString("reason") : null, detail ? rs.getString("work_time") : null,
                detail ? rs.getString("budget") : null, rs.getObject("expires_at", OffsetDateTime.class),
                images == null ? List.of() : Arrays.asList((String[]) images.getArray()), detail ? rs.getString("video") : null);
    }
}
