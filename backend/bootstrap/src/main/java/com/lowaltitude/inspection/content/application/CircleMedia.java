package com.lowaltitude.inspection.content.application;

import java.io.IOException;
import java.io.OutputStream;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import com.lowaltitude.inspection.content.application.CircleIdentity.Actor;
import com.lowaltitude.inspection.ops.common.OpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 圈内文件只保留经过重新编码的内容。引用路径不携带凭证，读取时按原身份和使用位置重新授权。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class CircleMedia {
    static final String PATH = "/api/v1/circle/media/";
    static final String VIDEO = "video/mp4";
    static final String IMAGE = MediaType.IMAGE_JPEG_VALUE;
    private static final long DAILY_BYTES = 200L * 1024 * 1024;

    private final JdbcTemplate db;
    private final NamedParameterJdbcTemplate named;

    private final boolean chat;

    public CircleMedia(JdbcTemplate db) {
        this(db, false);
    }

    @Autowired
    public CircleMedia(JdbcTemplate db, @Value("${circle.chat-enabled:false}") boolean chat) {
        this.chat = chat;
        this.db = db;
        this.named = new NamedParameterJdbcTemplate(db);
    }

    public void check(Actor actor, Collection<String> urls) {
        if (urls == null || urls.isEmpty()) return;
        Set<UUID> ids = new LinkedHashSet<>();
        for (String url : urls) ids.add(parse(url));
        checkType(actor, ids, IMAGE, false);
    }

    public void checkVideo(Actor actor, String url) {
        if (url != null && !url.isEmpty()) checkType(actor, Set.of(parse(url)), VIDEO, false);
    }

    public void checkPrivate(Actor actor, String url) {
        if (url == null || url.isEmpty()) return;
        requireChat();
        checkType(actor, Set.of(parse(url)), IMAGE, true);
    }

    void requireChat() {
        if (!chat) throw new ContentNotFoundException();
    }

    private static UUID parse(String url) {
        if (url == null || !url.startsWith(PATH) || url.length() != PATH.length() + 36) {
            throw new IllegalArgumentException("invalid circle media");
        }
        UUID id = UUID.fromString(url.substring(PATH.length()));
        if (!url.equals(PATH + id)) throw new IllegalArgumentException("invalid circle media");
        return id;
    }

    private void checkType(Actor actor, Set<UUID> ids, String type, boolean privateMessage) {
        Integer found = named.queryForObject("""
                SELECT count(*) FROM circle_media
                WHERE id IN (:ids) AND account_id=:user AND is_pilot=:pilot AND mime_type=:mime AND private_message=:privateMessage
                """, viewer(actor).addValue("ids", ids).addValue("mime", type)
                .addValue("privateMessage", privateMessage), Integer.class);
        if (found == null || found != ids.size()) throw new IllegalArgumentException("invalid circle media");
    }

    private enum Limit implements OpsError {
        UPLOAD;
        public int httpStatus() { return 429; }
        public String code() { return "CIRCLE_MEDIA_LIMIT"; }
        public String message() { return "上传过于频繁或已达当日限额，请稍后再试"; }
    }

    void checkQuota(Actor actor, long bytes) {
        if (Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM circle_profile WHERE account_id=? AND identity_kind=? AND banned)
                """, Boolean.class, actor.accountId(), actor.pilot() ? "PILOT" : "CUSTOMER"))) {
            throw new ContentException(ContentException.Error.FORBIDDEN);
        }
        if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT count(*) FILTER (WHERE created_at > statement_timestamp()-interval '10 minutes') < 30
                       AND coalesce(sum(octet_length(data)),0)+? <= ?
                  FROM circle_media WHERE account_id=? AND is_pilot=?
                   AND created_at > statement_timestamp()-interval '24 hours'
                """, Boolean.class, bytes, DAILY_BYTES, actor.accountId(), actor.pilot()))) {
            throw new OpsException(Limit.UPLOAD);
        }
    }

    @Transactional
    public String store(Actor actor, byte[] data, boolean video) {
        return store(actor, data, video, false);
    }

    @Transactional
    public String store(Actor actor, byte[] data, boolean video, boolean privateMessage) {
        if (privateMessage) {
            requireChat();
            if (video) throw new IllegalArgumentException("private messages require images");
        }
        // 同账号并发上传不能各自通过剩余额度检查。转码在事务外完成。
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", (rs, n) -> true,
                "circle-media:" + actor.accountId() + ":" + actor.pilot());
        checkQuota(actor, data.length);
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO circle_media(id,account_id,is_pilot,mime_type,data,private_message) VALUES (?,?,?,?,?,?)",
                id, actor.accountId(), actor.pilot(), video ? VIDEO : IMAGE, data, privateMessage);
        return PATH + id;
    }

    // 数据库存储的 bytea 最多约 1 GiB。即使客户端请求整部视频也只按窗口读取。
    private static final int BUFFER = 1024 * 1024;
    private static final Pattern BYTES = Pattern.compile("bytes=([0-9]*)-([0-9]*)", Pattern.CASE_INSENSITIVE);
    private record Range(int first, int last) {
        private static final Range INVALID = new Range(0, -1);

        static Range parse(String request) {
            if (request == null) return new Range(0, Integer.MAX_VALUE);
            var parts = BYTES.matcher(request.strip());
            if (!parts.matches()) return INVALID;
            try {
                int end = parts.group(2).isEmpty() ? Integer.MAX_VALUE : offset(parts.group(2));
                if (parts.group(1).isEmpty()) {
                    // 负起点代表尾部字节数，由数据库根据真实长度换算。
                    return parts.group(2).isEmpty() || end == 0 ? INVALID : new Range(-end, Integer.MAX_VALUE);
                }
                return new Range(offset(parts.group(1)), end);
            } catch (NumberFormatException invalid) {
                return INVALID;
            }
        }

        private static int offset(String value) {
            return (int) Math.min(Long.parseLong(value), Integer.MAX_VALUE);
        }
    }

    private interface Next {
        Asset read(Range range);
    }

    record Asset(String type, int first, int last, int total, byte[] data, Next next) {
        void writeTo(OutputStream output) throws IOException {
            Asset part = this;
            while (true) {
                output.write(part.data);
                int start = part.first + part.data.length;
                if (start > last) return;
                part = next.read(new Range(start, last));
            }
        }
    }

    private static MapSqlParameterSource viewer(Actor actor) {
        return new MapSqlParameterSource().addValue("user", actor == null ? null : actor.accountId())
                .addValue("pilot", actor != null && actor.pilot());
    }

    private static final String ATTACHED = """
            SELECT 1 FROM circle_profile owner
             WHERE owner.account_id=m.account_id AND (owner.identity_kind='PILOT')=m.is_pilot
            """;

    private static final String PUBLIC = ATTACHED + """
               AND NOT owner.banned AND %s
               AND NOT EXISTS (
                    SELECT 1 FROM circle_profile v JOIN circle_edge e ON
                     ((e.owner_id=v.id AND e.target_id=owner.id) OR (e.target_id=v.id AND e.owner_id=owner.id))
                    WHERE v.account_id=:user AND (v.identity_kind='PILOT')=:pilot AND e.kind='BLOCK')
               AND ((owner.public_confirmed AND (:url=owner.avatar_url OR :url=ANY(owner.works)))
                    OR EXISTS (
                       SELECT 1 FROM circle_post p
                       JOIN circle_category c ON c.code=p.category AND c.enabled
                       LEFT JOIN platform_city city ON city.city_code=p.city_code
                      WHERE p.owner_id=owner.id AND p.status='PUBLISHED'
                        AND (p.city_code='ALL' OR (city.status='ACTIVE' AND city.service_status='OPEN'))
                        AND (p.expires_at IS NULL OR p.expires_at>statement_timestamp())
                        AND (:url=ANY(p.images) OR :url=p.video)))
            """.formatted(CircleIdentity.visible("owner"));

    private static final String REVIEW = ATTACHED + """
               AND ((owner.public_confirmed AND (:url=owner.avatar_url OR :url=ANY(owner.works)))
                    OR EXISTS (SELECT 1 FROM circle_post p WHERE p.owner_id=owner.id AND p.status<>'DELETED'
                               AND (:url=ANY(p.images) OR :url=p.video)))
            """;

    // 私信与公开素材不可互用。接收方只能在双方身份仍有效且未拉黑时读取。
    private static final String RECEIVED = ATTACHED + """
               AND NOT owner.banned AND %s
               AND EXISTS (
                   SELECT 1 FROM circle_message msg JOIN circle_profile dest ON dest.id=msg.recipient_id
                    WHERE msg.sender_id=owner.id AND msg.image=:url
                      AND dest.account_id=:user AND (dest.identity_kind='PILOT')=:pilot
                      AND NOT dest.banned AND %s
                      AND NOT EXISTS (SELECT 1 FROM circle_edge b WHERE b.kind='BLOCK'
                          AND ((b.owner_id=owner.id AND b.target_id=dest.id)
                            OR (b.target_id=owner.id AND b.owner_id=dest.id))))
            """.formatted(CircleIdentity.visible("owner"), CircleIdentity.visible("dest"));

    // 运营仅可查阅未处理举报中指明的单条消息图片。处置后立即失去访问权。
    private static final String EVIDENCE = ATTACHED + """
               AND EXISTS (
                   SELECT 1 FROM circle_message msg JOIN circle_report r ON r.message_id=msg.id
                    WHERE msg.sender_id=owner.id AND msg.image=:url AND r.evidence_image=msg.image
                      AND r.status='OPEN' AND r.target_type='MESSAGE'
                      AND r.reporter_id=msg.recipient_id AND r.target_id=msg.sender_id)
            """;

    Asset read(Actor actor, UUID id, String range) {
        String permission = """
                (NOT m.private_message OR :chat) AND (
                    (m.account_id=:user AND m.is_pilot=:pilot)
                    OR (NOT m.private_message AND EXISTS (%s))
                    OR (m.private_message AND EXISTS (%s)))
                """.formatted(PUBLIC, RECEIVED);
        return load(id, viewer(actor).addValue("chat", chat), permission, Range.parse(range));
    }

    /** 审核入口仅供平台运营，禁止按文件 ID 读取未提交的私有上传。 */
    Asset review(UUID id, String range) {
        String permission = "(NOT m.private_message AND EXISTS (%s)) OR (m.private_message AND EXISTS (%s))";
        return load(id, new MapSqlParameterSource(), permission.formatted(REVIEW, EVIDENCE), Range.parse(range));
    }

    private Asset load(UUID id, MapSqlParameterSource args, String permission, Range range) {
        // 每段读取重新鉴权，包括无效范围。无权访问的请求始终没有记录，不能通过 416 得知文件大小。
        String sql = """
                SELECT mime_type, first_byte, last_byte, total,
                       CASE WHEN first_byte <= last_byte THEN
                           substring(data FROM first_byte + 1 FOR least(:buffer, last_byte - first_byte + 1))
                       END AS payload
                  FROM (
                      SELECT m.mime_type, m.data, octet_length(m.data) AS total,
                             CASE WHEN :first < 0 THEN greatest(0, octet_length(m.data) + :first)
                                  ELSE :first END AS first_byte,
                             least(octet_length(m.data) - 1, :last) AS last_byte
                        FROM circle_media m
                       WHERE m.id=:id AND (%s)
                  ) authorized
                """.formatted(permission);
        args.addValue("id", id).addValue("url", PATH + id).addValue("buffer", BUFFER)
                .addValue("first", range.first()).addValue("last", range.last());
        return named.query(sql, args,
                (rs, n) -> new Asset(rs.getString(1), rs.getInt(2), rs.getInt(3), rs.getInt(4), rs.getBytes(5),
                        next -> load(id, args, permission, next)))
                .stream().findFirst().orElseThrow(ContentNotFoundException::new);
    }
}
