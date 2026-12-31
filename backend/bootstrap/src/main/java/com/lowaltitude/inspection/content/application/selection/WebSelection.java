package com.lowaltitude.inspection.content.application.selection;

import com.google.common.net.InternetDomainName;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Hit;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Research;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic;
import com.lowaltitude.inspection.identity.domain.IdentityAccountPort;
import com.lowaltitude.inspection.identity.domain.IdentityAccountStatus;
import java.net.URI;
import java.time.OffsetDateTime;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/** 全网资料只有事实和引用，不写入授权来源，也不请求检索返回的任意 URL。 */
@Component
@ConditionalOnProperty(prefix="spring.datasource", name="url")
class WebSelection {
    private final IdentityAccountPort accounts;
    private final WebCovers covers;
    private final boolean enabled;
    private final String publisher;

    WebSelection(IdentityAccountPort accounts, WebCovers covers,
                 @Value("${content.ai.web.enabled:true}") boolean enabled,
                 @Value("${content.ai.web.publisher:}") String publisher) {
        this.accounts = accounts;
        this.covers = covers;
        this.enabled = enabled;
        this.publisher = publisher.strip();
    }

    boolean enabled() { return enabled; }
    boolean coversReady() { return covers.ready(); }
    String selectTheme(Topic topic, UUID actor) { return covers.select(topic,actor); }
    boolean allowsTheme(Topic topic, String url) { return covers.permits(topic,url); }

    // 手动检索以操作人留痕。定时任务只接受明确指定的执行人或唯一配置的运营。
    UUID actor(UUID requester, Set<String> managers) {
        if (!enabled) return null;
        if (requester != null) {
            return managers.contains(requester.toString()) && active(requester) ? requester : null;
        }
        String configured = publisher.isEmpty() && managers.size()==1 ? managers.iterator().next() : publisher;
        if (configured.isEmpty()) return null;
        try {
            UUID id = UUID.fromString(configured);
            return active(id) ? id : null;
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    boolean permitted(UUID actor, Set<String> managers) {
        return enabled && actor != null && (managers.contains(actor.toString()) ||
                actor.toString().equalsIgnoreCase(publisher)) && active(actor);
    }

    boolean active(UUID id) {
        return accounts.findBySubjectId(id).filter(a -> a.subjectId().equals(id)
                && a.status() == IdentityAccountStatus.ACTIVE && a.roles().contains("PLATFORM_OPERATOR")).isPresent();
    }

    void add(SelectionDesk desk, UUID actor, Topic topic, Research item, boolean queryAllowed) {
        if (!permitted(actor,desk.managers()) || !valid(item,desk.now())) return;
        var cover = covers.select(topic, actor);
        boolean image = cover != null && covers.permits(topic,cover) && desk.media().isUploadedUrl(cover,false);
        desk.database().sql("""
                INSERT INTO content_news_selection
                  (id,mode,topic,title,title_key,url,secondary_url,primary_title,secondary_title,created_at,
                   original_at,category,evidence,web_actor,research_id,recheck_required,cover_url,cover_kind,state,reason,publish_allowed)
                VALUES (?,'WEB',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT DO NOTHING
                """).params(UUID.randomUUID(),topic.name(),item.title(),SelectionDesk.key(item.title()),
                        item.primary().url(),item.secondary()==null ? null : item.secondary().url(),
                        item.primary().title(),item.secondary()==null ? null : item.secondary().title(),
                        desk.now(),item.publishedAt(),item.category(),item.facts(),actor,item.traceId(),item.needsRecheck())
                .param(image ? cover : null).param(image ? "THEME" : null).param(cover==null || image ? "READY" : "BLOCKED")
                .param(cover==null || image ? null : "已选封面核验失败，未发布")
                .param(queryAllowed && desk.autoPublish()).update();
    }

    static boolean valid(Research item, OffsetDateTime now) {
        if (item == null || item.needsRecheck() || item.title()==null || item.title().strip().length()<5 || item.title().length()>120
                || item.category()==null || !Set.of("TECHNOLOGY","NEW_PRODUCT").contains(item.category())
                || item.facts()==null || item.facts().strip().codePoints().count()<NewsSelectionPolicy.MIN_WEB_FACTS || item.facts().length()>6000
                || !NewsSelectionPolicy.allowed(item.title()) || !NewsSelectionPolicy.allowed(item.facts())
                || item.publishedAt()==null || item.publishedAt().isBefore(now.minusDays(NewsSelectionPolicy.LOOKBACK_DAYS))
                || item.publishedAt().isAfter(now)
                || item.traceId()==null || !item.traceId().matches("[A-Za-z0-9_-]{1,100}")) return false;
        String first = site(item.primary());
        if (first == null) return false;
        if (item.secondary() == null) return NewsSelectionPolicy.authoritative(item.primary(),item.facts());
        String second = site(item.secondary());
        return second != null && !first.equals(second);
    }

    private static String site(Hit hit) {
        if (hit == null || hit.url()==null || hit.title()==null || hit.title().isBlank()
                || hit.title().length()>512 || !NewsSelectionPolicy.allowed(hit.title())) return null;
        try {
            String host = URI.create(hit.url()).getHost();
            NewsSelectionPolicy.link(hit.url(),host);
            var name = InternetDomainName.from(host);
            return name.isUnderRegistrySuffix() ? name.topDomainUnderRegistrySuffix().toString() : null;
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }
}
