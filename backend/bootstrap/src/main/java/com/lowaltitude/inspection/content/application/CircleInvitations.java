package com.lowaltitude.inspection.content.application;

import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.crew.CrewEligibility;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;

/** 只按工作名片查公开机构，不解析个人号的关联，也不允许通过工作授权代客户发单。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class CircleInvitations {
    private final JdbcClient db;
    private final CircleIdentity identities;
    private final CircleReader reader;
    private final boolean enabled;

    public CircleInvitations(JdbcClient db, CircleIdentity identities, CircleReader reader,
                             @Value("${circle.enabled:false}") boolean circle,
                             @Value("${crew.enabled:false}") boolean crew) {
        this.db = db;
        this.identities = identities;
        this.reader = reader;
        this.enabled = circle && crew;
    }

    public record SourcePost(String title, String body, String cityCode, String budget, String workTime) {}
    public record Options(String name, String providerName, boolean canInvite, SourcePost post) {}
    public record Source(Options options, UUID pilot, UUID provider) {}

    static Source available(JdbcClient db, CircleIdentity.Actor actor, UUID me, UUID id, boolean lock) {
        return db.sql("""
                SELECT a.account_id, a.name, o.id, o.organization_name
                FROM circle_profile a JOIN identity_user u ON u.id=a.account_id
                JOIN identity_organization o ON o.id=u.default_organization_id
                WHERE a.id=:id AND a.account_id<>:customer AND a.identity_kind='PILOT'
                  AND a.public_confirmed AND NOT a.banned AND %s AND %s
                  AND NOT EXISTS (SELECT 1 FROM circle_link l WHERE l.customer_id=:customer AND l.pilot_id=a.account_id)
                  AND NOT EXISTS (SELECT 1 FROM circle_profile own WHERE own.id=:me AND own.banned)
                """.formatted(CircleReader.unblocked("a"), CrewEligibility.eligible("a.account_id","o.id"))
                + (lock ? " FOR SHARE OF a,u,o" : ""))
                .param("id",id).param("customer",actor.accountId()).param("me",me)
                .query((r,n)->new Source(new Options(r.getString(2),r.getString(4),true,null),
                        r.getObject(1,UUID.class),r.getObject(3,UUID.class))).optional().orElse(null);
    }

    public Source source(Authentication auth, String kind, String grant, UUID userId, UUID postId, boolean write) {
        if (!enabled) throw new ContentNotFoundException();
        if (grant != null || (kind != null && !"CUSTOMER".equals(kind)))
            throw new ContentException(ContentException.Error.FORBIDDEN);
        var actor = identities.require(auth, "CUSTOMER");
        if ((userId == null) == (postId == null)) throw new IllegalArgumentException("one invitation source required");
        var me = reader.current(actor);
        if (userId != null) {
            Source target = available(db, actor, me, userId, write);
            if (target == null) throw new ContentNotFoundException();
            return target;
        }
        var post = reader.find(me, postId, false, write);
        if (!post.mine() || !Set.of("PILOT","PROJECT","TECH","PARTNER").contains(post.category()))
            throw new ContentNotFoundException();
        var form = new SourcePost(post.title(), post.body(), post.cityCode(), post.budget(), post.workTime());
        return new Source(new Options("", "", false, form), null, null);
    }
}
