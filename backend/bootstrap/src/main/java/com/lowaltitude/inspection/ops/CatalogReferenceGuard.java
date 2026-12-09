package com.lowaltitude.inspection.ops;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.ops.common.CatalogServiceReferences;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** 在写入内容或直播的关联事务内调用，和草稿删除串行。外部未知 ID 沿用原有关联规则。 */
@Component
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public final class CatalogReferenceGuard implements CatalogServiceReferences {
    private final JdbcClient db;

    public CatalogReferenceGuard(JdbcClient db) {
        this.db = db;
    }

    public boolean allowsReference(String targetType, UUID id) {
        String query = switch (targetType) {
            case "PRODUCT" -> "SELECT status FROM mall_product WHERE id = ? FOR SHARE";
            case "ACTIVITY" -> "SELECT status FROM activity WHERE id = ? FOR SHARE";
            case "VENUE" -> "SELECT status FROM venue WHERE id = ? FOR SHARE";
            case "INSPECTION_SERVICE" -> "SELECT status FROM inspection_service WHERE id = ? FOR SHARE";
            case "PRO_SERVICE" -> "SELECT status FROM pro_service WHERE id = ? FOR SHARE";
            default -> null;
        };
        return query == null || db.sql(query).param(id).query(String.class).optional()
                .map(status -> !"DELETED".equals(status)).orElse(true);
    }

    @Override
    public Set<UUID> referencedServiceIds(String type, List<UUID> ids) {
        if (ids.isEmpty()) return Set.of();
        // 场馆删除后，个人收藏和既有客服卡片保留历史记录；运营仍可解除内容、专题和直播的入口。
        return Set.copyOf(db.sql("""
                SELECT r.ref_id FROM content_article_ref r JOIN content_article a ON a.id = r.article_id
                WHERE r.ref_type = :type AND r.ref_id IN (:ids) AND a.deleted_at IS NULL
                UNION
                SELECT i.item_id FROM content_topic_item i JOIN content_topic t ON t.id = i.topic_id
                WHERE i.item_type = :type AND i.item_id IN (:ids) AND t.deleted_at IS NULL
                UNION
                SELECT ref_id FROM live_room_item WHERE item_type = :type AND ref_id IN (:ids)
                UNION
                SELECT card_ref_id FROM support_message WHERE :type <> 'VENUE' AND card_type = :type AND card_ref_id IN (:ids)
                UNION
                SELECT target_id FROM favorite_item WHERE :type <> 'VENUE' AND target_type = :type AND target_id IN (:ids)
                """).param("type", type).param("ids", ids).query(UUID.class).list());
    }
}
