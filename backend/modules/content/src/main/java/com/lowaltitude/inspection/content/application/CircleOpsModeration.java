package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.CircleOpsViews.*;

import com.lowaltitude.inspection.content.application.ops.ContentOpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 仅处理圈内数据。操作与审计在同一事务写入，旧版本不重复执行。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class CircleOpsModeration {
    private final JdbcClient db;

    CircleOpsModeration(JdbcClient db) {
        this.db = db;
    }

    @Transactional
    public Result apply(Command command, UUID actor, String actorName) {
        if (actor == null || actorName == null || actorName.isBlank() || command == null || command.id() == null
                || command.action() == null || command.version() == null || command.version() < 0) {
            throw new IllegalArgumentException("command");
        }
        boolean category = "CATEGORY".equals(command.action());
        String key = command.id();
        if (key.isBlank() || key.length() > 64) throw new IllegalArgumentException("id");
        UUID id = category ? null : UUID.fromString(key);
        String reason = switch (command.action()) {
            case "REJECT", "HIDE", "RESOLVE" -> required(command.reason(), 300);
            case "BAN" -> flag(command) ? required(command.reason(), 300) : "解除禁言";
            case "HIDE_COMMENT" -> flag(command) ? "隐藏评论" : "恢复评论";
            case "PIN" -> flag(command) ? "置顶" : "取消置顶";
            case "RECOMMEND" -> flag(command) ? "推荐" : "取消推荐";
            case "CATEGORY" -> (flag(command) ? "启用 " : "停用 ") + required(command.label(), 16);
            case "APPROVE" -> "审核通过并发布";
            default -> throw new IllegalArgumentException("action");
        };
        int changed = switch (command.action()) {
            case "CATEGORY" -> category(command);
            case "BAN" -> db.sql("""
                    UPDATE circle_profile SET banned=:value, ban_reason=:reason, updated_at=now(), version=version+1
                     WHERE id=:id AND version=:version AND banned<>:value
                    """).param("id", id).param("version", command.version()).param("value", command.value())
                    .param("reason", command.value() ? reason : "").update();
            case "RESOLVE" -> db.sql("""
                    UPDATE circle_report SET status='CLOSED', resolution=:reason, updated_at=now(), version=version+1
                     WHERE id=:id AND version=:version AND status='OPEN'
                    """).param("id", id).param("version", command.version()).param("reason", reason).update();
            case "HIDE_COMMENT" -> db.sql("""
                    UPDATE circle_comment SET hidden=:value, updated_at=now(), version=version+1
                     WHERE id=:id AND version=:version AND hidden<>:value
                    """).param("id", id).param("version", command.version()).param("value", command.value()).update();
            default -> post(id, command, reason);
        };
        if (changed != 1) throw new OpsException(ContentOpsError.VERSION_CONFLICT);
        db.sql("""
                INSERT INTO circle_ops_change(id, actor_id, actor_name, action, target_id, reason, version, created_at)
                VALUES (:id, :actor, :name, :action, :target, :reason, :version, now())
                """).param("id", UUID.randomUUID()).param("actor", actor).param("name", actorName)
                .param("action", command.action()).param("target", category ? key : id.toString()).param("reason", reason)
                .param("version", command.version()).update();
        notifyAffected(command, id);
        return new Result(true);
    }

    // 运营姓名、举报对象、处理证据仅保留在治理记录中。收件人由受影响行决定，不信任请求指定的身份。
    private void notifyAffected(Command cmd, UUID id) {
        String body = switch (cmd.action()) {
            case "APPROVE" -> "你的帖子已通过审核并发布。";
            case "REJECT" -> "你的帖子未通过审核，请查看原因并修改后重新提交。";
            case "HIDE" -> "你的帖子已下架，请查看帖子详情。";
            case "BAN" -> cmd.value() ? "你在飞行圈的发言权限已暂停。" : "你在飞行圈的发言权限已恢复。";
            case "RESOLVE" -> "你提交的飞行圈举报已处理。";
            default -> null;
        };
        if (body == null) return;
        String recipient = switch (cmd.action()) {
            case "RESOLVE" -> "SELECT reporter_id AS recipient, NULL::uuid AS post FROM circle_report WHERE id=:id";
            case "BAN" -> "SELECT id AS recipient, NULL::uuid AS post FROM circle_profile WHERE id=:id";
            default -> "SELECT owner_id AS recipient, id AS post FROM circle_post WHERE id=:id";
        };
        int count = db.sql("""
                INSERT INTO circle_notice(id, recipient_id, actor_id, kind, body, post_id)
                SELECT :notice, recipient, NULL, :kind, :body, post FROM (%s) affected
                """.formatted(recipient)).param("id", id).param("notice", UUID.randomUUID())
                .param("kind", cmd.action()).param("body", body).update();
        if (count != 1) throw new OpsException(ContentOpsError.VERSION_CONFLICT);
    }

    private int post(UUID id, Command cmd, String reason) {
        if (cmd.action().equals("PIN") || cmd.action().equals("RECOMMEND")) {
            String column = "PIN".equals(cmd.action()) ? "pinned" : "recommended";
            return db.sql("""
                    UPDATE circle_post SET %1$s=:value, updated_at=now(), version=version+1
                     WHERE id=:id AND version=:version AND status='PUBLISHED' AND %1$s<>:value
                       AND (expires_at IS NULL OR expires_at>now())
                    """.formatted(column)).param("value", cmd.value()).param("version", cmd.version()).param("id", id).update();
        }
        String next = switch (cmd.action()) {
            case "APPROVE" -> "PUBLISHED";
            case "REJECT" -> "REJECTED";
            case "HIDE" -> "HIDDEN";
            default -> throw new IllegalArgumentException("action");
        };
        return db.sql("""
                UPDATE circle_post p SET status=:next, reason=:reason, pinned=false, recommended=false,
                                         updated_at=now(), version=version+1
                 WHERE p.id=:id AND p.version=:version AND (p.expires_at IS NULL OR p.expires_at>now())
                   AND ((:next='PUBLISHED' AND p.status IN ('PENDING','HIDDEN')
                         AND EXISTS (SELECT 1 FROM circle_category c WHERE c.code=p.category AND c.enabled)
                         AND (p.city_code='ALL' OR EXISTS (SELECT 1 FROM platform_city city
                              WHERE city.city_code=p.city_code AND city.status='ACTIVE' AND city.service_status='OPEN'))
                         AND EXISTS (SELECT 1 FROM circle_profile u WHERE u.id=p.owner_id AND NOT u.banned AND %s))
                        OR (:next='HIDDEN' AND p.status='PUBLISHED')
                        OR (:next='REJECTED' AND p.status='PENDING'))
                """.formatted(CircleIdentitySql.visible("u"))).param("id", id).param("version", cmd.version()).param("next", next)
                .param("reason", "PUBLISHED".equals(next) ? "" : reason).update();
    }

    private int category(Command cmd) {
        try {
            return db.sql("""
                    UPDATE circle_category SET label=:label, enabled=:value, updated_at=now(), version=version+1
                     WHERE code=:code AND version=:version AND (label<>:label OR enabled<>:value)
                    """).param("code", cmd.id()).param("version", cmd.version())
                    .param("value", cmd.value()).param("label", cmd.label().strip()).update();
        } catch (DuplicateKeyException duplicate) {
            throw new IllegalArgumentException("duplicate category label");
        }
    }

    private static boolean flag(Command command) {
        if (command.value() == null) throw new IllegalArgumentException("value");
        return command.value();
    }

    private static String required(String value, int max) {
        if (value == null || value.isBlank() || value.strip().length() > max) throw new IllegalArgumentException("text");
        return value.strip();
    }
}
