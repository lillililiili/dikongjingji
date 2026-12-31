package com.lowaltitude.inspection.content.application.selection;

import com.lowaltitude.inspection.content.application.NewsIntelligence;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic;
import com.lowaltitude.inspection.content.application.ops.ContentOpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.common.OpsText;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix="spring.datasource", name="url")
public class SelectionDesk {
    public enum Status { FOUND, READY, PROCESSING, BLOCKED, PUBLISHED, WITHDRAWN }
    public record Grant(String name, String domain, String licenseRef, OffsetDateTime expiresAt, boolean rightsConfirmed,
                        boolean allowReprint, boolean allowOriginalImage) {
        Grant(String name, String domain, String licenseRef, OffsetDateTime expiresAt, boolean confirmed) {
            this(name,domain,licenseRef,expiresAt,confirmed,false,false);
        }
    }
    public record Source(UUID id, String name, String domain, String licenseRef, OffsetDateTime expiresAt, boolean active,
                         boolean allowReprint, boolean allowOriginalImage) {}
    public record Material(UUID sourceId, Topic topic, String title, String url, OffsetDateTime publishedAt,
                           String evidence, String coverUrl, String category, boolean rightsConfirmed,
                           boolean reprintAuthorized, boolean imageAuthorized, String originalAuthor, String imageCredit) {
        Material(UUID sourceId, Topic topic, String title, String url, OffsetDateTime publishedAt,
                 String evidence, String coverUrl, String category, boolean confirmed) {
            this(sourceId,topic,title,url,publishedAt,evidence,coverUrl,category,confirmed,false,false,null,null);
        }
    }
    public record Item(UUID id, String topic, String status, String title, String url, UUID sourceId, OffsetDateTime createdAt,
                       String reason, UUID articleId, String summary, String mode, String secondaryUrl, String generatedTitle,
                       String publishingKind, String coverKind, String originalAuthor, String imageCredit) {}
    public record Page(boolean ready, boolean autoPublish, boolean canManage, boolean canSearch, List<Source> sources,
                       List<Item> items, long total, int page, int size, Map<Topic,Long> counts,
                       boolean webEnabled, boolean coverReady) {}

    final JdbcClient db;
    final OpsMediaService media;
    final Clock clock;
    final Optional<NewsIntelligence> ai;
    final Set<String> managers;
    final boolean autoPublish;
    final int limit;
    final WebSelection web;

    public SelectionDesk(JdbcClient db, OpsMediaService media, Clock clock, Optional<NewsIntelligence> ai,
                         @Value("${content.ai.managers:}") String managers,
                         @Value("${content.ai.auto-publish:false}") boolean autoPublish,
                         @Value("${content.ai.daily-limit:5}") int limit, WebSelection web) {
        this.web = web;
        this.db = db;
        this.media = media;
        this.clock = clock;
        this.ai = ai;
        this.managers = Set.copyOf(Arrays.stream(managers.split(",")).map(String::strip).filter(s -> !s.isBlank()).toList());
        this.autoPublish = autoPublish && limit > 0;
        this.limit = Math.min(limit,100);
    }

    // 通过实例方法读取依赖，避免直接读取 Spring 事务代理的未初始化字段。
    JdbcClient database() { return db; }
    OpsMediaService media() { return media; }
    WebSelection web() { return web; }
    Set<String> managers() { return managers; }
    NewsIntelligence intelligence() { return ai.orElseThrow(); }
    boolean autoPublish() { return autoPublish; }
    int dailyLimit() { return limit; }
    OffsetDateTime now() { return OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC); }
    boolean ready() { return ai.filter(NewsIntelligence::ready).isPresent(); }
    boolean authorized(UUID actor) { return actor != null && managers.contains(actor.toString()); }
    private void requireManager(UUID actor) {
        if (!authorized(actor)) throw new AccessDeniedException("news authorization required");
    }
    static OpsException conflict() { return new OpsException(ContentOpsError.STATUS_CONFLICT); }
    static OpsException missing() { return new OpsException(ContentOpsError.NOT_FOUND); }

    @Transactional(readOnly=true)
    public Page list(UUID actor, Topic topic, Status state, int page, int size) {
        OpsText.page(page,size,50);
        boolean manage = authorized(actor);
        var sources = db.sql("""
                SELECT id,name,domain,CASE WHEN ? THEN license_ref ELSE '' END AS license_ref,
                       expires_at,revoked_at IS NULL AS active,allow_reprint,allow_original_image
                FROM content_news_source ORDER BY registered_at DESC,id
                """).param(manage).query(Source.class).list();
        String where = " FROM content_news_selection WHERE (?='' OR topic=?) AND (?='' OR state=?)";
        String t = Objects.toString(topic,""), s = Objects.toString(state,"");
        long total = db.sql("SELECT count(*)"+where).params(t,t,s,s).query(Long.class).single();
        var items = db.sql("""
                SELECT id,topic,state AS status,title,url,source_id,created_at,reason,article_id,summary,
                       mode,secondary_url,generated_title,
                       CASE WHEN mode='WEB' THEN 'WEB' WHEN reprint_authorized THEN 'REPRINT'
                            WHEN granted_by IS NOT NULL THEN 'SUMMARY' END AS publishing_kind,
                       CASE WHEN published_at IS NOT NULL AND cover_url IS NULL THEN 'TEXT_ONLY'
                            WHEN cover_kind IN ('ORIGINAL','SUPPLIED','THEME') THEN cover_kind END AS cover_kind,
                       original_author,image_credit
                """ + where + " ORDER BY created_at DESC,id LIMIT ? OFFSET ?")
                .params(t,t,s,s,size,((long)page-1)*size).query(Item.class).list();
        Map<Topic,Long> counts = new EnumMap<>(Topic.class);
        for (Topic key : Topic.values()) counts.put(key,0L);
        db.sql("SELECT topic,count(*) FROM content_news_query WHERE started_at >= ? GROUP BY topic")
                .param(now().minusDays(7)).query((rs,n) -> counts.put(Topic.valueOf(rs.getString(1)),rs.getLong(2))).list();
        boolean enabled = ready();
        boolean canSearch = manage && enabled && (web.actor(actor,managers)!=null ||
                sources.stream().anyMatch(x -> x.active && x.expiresAt.isAfter(now())));
        return new Page(enabled,autoPublish && enabled,manage,canSearch,sources,items,total,page,size,counts,
                web.enabled(), web.coversReady());
    }

    @Transactional
    public void register(UUID actor, Grant form) {
        requireManager(actor);
        String domain = NewsSelectionPolicy.domain(form.domain);
        String name = OpsText.required(form.name,40,"name");
        String ref = OpsText.required(form.licenseRef,100,"licenseRef");
        if (!form.rightsConfirmed || name.length()<2 || ref.length()<2 || !NewsSelectionPolicy.allowed(name)
                || form.expiresAt == null || !form.expiresAt.isAfter(now())) throw new IllegalArgumentException("grant");
        if (db.sql("""
                INSERT INTO content_news_source(id,name,domain,license_ref,expires_at,registered_by,registered_at,
                                                allow_reprint,allow_original_image)
                VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
                """).params(UUID.randomUUID(),name,domain,ref,form.expiresAt,actor,now(),
                        form.allowReprint,form.allowOriginalImage).update()!=1) throw conflict();
    }

    Source lock(UUID id) {
        if (id == null) throw new IllegalArgumentException("source");
        return db.sql("""
                SELECT id,name,domain,license_ref,expires_at,revoked_at IS NULL AS active,allow_reprint,allow_original_image
                FROM content_news_source WHERE id=? FOR UPDATE
                """).param(id).query(Source.class).optional().orElseThrow(SelectionDesk::missing);
    }

    static String key(String title) {
        String key = NewsSelectionPolicy.fingerprint(title);
        if (key.isBlank() || key.length()>360) throw new IllegalArgumentException("title");
        return key;
    }

    @Transactional
    public void submit(UUID actor, Material form) {
        submit(actor, form, true);
    }

    // 自动供稿可能从全网线索另建授权记录，需继承线索的许可，不能从客户端指定。
    @Transactional
    void submit(UUID actor, Material form, boolean leadAllowed) {
        requireManager(actor);
        String cover = OpsText.optional(form.coverUrl,500,"coverUrl");
        String author = credit(form.reprintAuthorized,form.originalAuthor);
        String photo = credit(form.imageAuthorized,form.imageCredit);
        if (!form.rightsConfirmed || form.topic==null || form.publishedAt==null
                || form.publishedAt.isBefore(now().minusDays(NewsSelectionPolicy.LOOKBACK_DAYS)) || form.publishedAt.isAfter(now())
                || form.category==null || !Set.of("TECHNOLOGY","NEW_PRODUCT").contains(form.category)
                || form.evidence==null || form.evidence.strip().length()<(form.reprintAuthorized ? 1 : 150)
                || form.evidence.length()>6000 || (cover!=null && !media.isUploadedUrl(cover,false))
                || (form.imageAuthorized && cover==null)) throw new IllegalArgumentException("material");
        var source = lock(form.sourceId);
        if (!source.active || !source.expiresAt.isAfter(now())) throw conflict();
        String url = NewsSelectionPolicy.link(form.url,source.domain);
        String title = OpsText.required(form.title,form.reprintAuthorized ? 60 : 120,"title");
        // 补原件只允许同来源同 URL 的未处理线索，已进入审核的版本不可被替换。
        var prior = db.sql("SELECT id FROM content_news_selection WHERE source_id=? AND url=? AND state='FOUND' FOR UPDATE")
                .params(form.sourceId,url).query(UUID.class).optional();
        UUID id = prior.orElseGet(UUID::randomUUID);
        String k = key(title);
        boolean publishAllowed = leadAllowed && autoPublish && ready();
        if (prior.isEmpty()) {
            if (db.sql("""
                    INSERT INTO content_news_selection(id,source_id,topic,title,title_key,url,state,created_at,publish_allowed)
                    VALUES (?,?,?,?,?,?,'FOUND',?,?) ON CONFLICT DO NOTHING
                    """).params(id,form.sourceId,form.topic.name(),title,k,url,now(),publishAllowed).update()!=1) throw conflict();
        } else if (db.sql("SELECT EXISTS(SELECT 1 FROM content_news_selection WHERE mode='LICENSED' AND title_key=? AND id<>?)")
                .params(k,id).query(Boolean.class).single()) throw conflict();
        db.sql("""
                UPDATE content_news_selection SET topic=?,title=?,title_key=?,original_at=?,evidence=?,
                    cover_url=?,category=?,granted_by=?,granted_at=?,state='READY',reprint_authorized=?,
                    image_authorized=?,original_author=?,image_credit=?,cover_kind=?,publish_allowed=publish_allowed AND ?
                WHERE id=? AND state='FOUND'
                """).params(form.topic.name(),title,k,form.publishedAt,form.evidence.strip(),
                cover,form.category,actor,now(),form.reprintAuthorized,form.imageAuthorized,author,photo,
                cover==null ? null : form.imageAuthorized ? "ORIGINAL" : "SUPPLIED",publishAllowed,id).update();
    }

    private static String credit(boolean licensed, String name) {
        if (!licensed) return null;
        var value=OpsText.required(name,60,"credit");
        if (!NewsSelectionPolicy.allowed(value)) throw new IllegalArgumentException("credit");
        return value;
    }

    @Transactional
    public void revoke(UUID actor, UUID id) {
        requireManager(actor);
        if (!lock(id).active) return;
        db.sql("UPDATE content_news_source SET revoked_at=?,revoked_by=? WHERE id=?").params(now(),actor,id).update();
        withdrawMatching(actor,"source_id",id,"来源授权已撤销");
    }

    @Transactional
    public void withdraw(UUID actor, UUID id) {
        requireManager(actor);
        if (withdrawMatching(actor,"id",id,"运营撤回")==0) throw conflict();
    }

    private int withdrawMatching(UUID actor, String column, UUID id, String reason) {
        var rows = db.sql("""
                UPDATE content_news_selection SET state='WITHDRAWN',withdrawn_by=?,withdrawn_at=?,reason=?,claim=NULL
                WHERE state <> 'WITHDRAWN' AND
                """ + column + "=? RETURNING id,article_id").params(actor,now(),reason,id).query().listOfRows();
        for (var row:rows) {
            Object article = row.get("article_id");
            if (article == null) continue;
            db.sql("""
                    UPDATE content_article SET status='OFFLINE',version=version+1,updated_at=?
                    WHERE id=? AND status='PUBLISHED'
                    """).params(now(),article).update();
            db.sql("""
                    INSERT INTO content_ops_change (id,subject_type,subject_id,action,summary,operator_id,operator_name,changed_at)
                    VALUES (?,'ARTICLE',?,'OFFLINE',?,?,'资讯核权',?)
                    """).params(UUID.randomUUID(),article,reason,actor,now()).update();
        }
        return rows.size();
    }

    @Transactional
    public void queue(UUID actor) {
        requireManager(actor);
        if (!ready() || !enqueue(actor)) throw conflict();
    }

    @Transactional
    public boolean enqueue(UUID actor) {
        if (!ready()) return false;
        UUID operator = web.actor(actor,managers);
        boolean licensed = db.sql("""
                SELECT EXISTS(SELECT 1 FROM content_news_source WHERE revoked_at IS NULL AND expires_at>?)
                """).param(now()).query(Boolean.class).single();
        if (operator == null && !licensed) return false;
        // 定时和手动共用北京时间段，同一小时反复点击不重复计费。
        var slot = now().truncatedTo(ChronoUnit.HOURS);
        int i=0;
        for (var query:NewsSelectionPolicy.queries(slot.getDayOfYear()+slot.getHour()/6)) {
            if (licensed) schedule(slot,i,query,actor,null);
            if (operator!=null) schedule(slot,i+10,query,actor,operator);
            i++;
        }
        return true;
    }

    private void schedule(OffsetDateTime slot, int index, NewsSelectionPolicy.Query query, UUID actor, UUID webActor) {
        db.sql("""
                INSERT INTO content_news_query(slot,ordinal,topic,query,requested_by,web_actor,publish_allowed)
                VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
                """).param(slot).param(index).param(query.topic().name()).param(query.text())
                .param(actor).param(webActor).param(autoPublish).update();
    }
}
