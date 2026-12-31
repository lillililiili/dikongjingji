package com.lowaltitude.inspection.content.application.selection;

import com.lowaltitude.inspection.content.application.NewsIntelligence;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Check;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Draft;
import com.lowaltitude.inspection.content.application.NewsIntelligence.FinalReview;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Hit;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy;
import com.lowaltitude.inspection.content.application.ops.ContentOpsService;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.*;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic;
import java.net.URI;
import java.time.*;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** 在库内短事务认领和发布。网络调用期间不持有数据库锁，撤权或超时后的结果作废。 */
@Service
@ConditionalOnProperty(prefix="spring.datasource", name="url")
public class SelectionWorker {
    private record Search(OffsetDateTime slot, int ordinal, String topic, String query, UUID webActor,
                          boolean publishAllowed) {}
    private record Site(UUID id, String domain) {}
    private record Picture(String url, String kind) {}
    private record Material(UUID id, UUID claim, UUID sourceId, String title, String url, String evidence,
                            String coverUrl, String category, OffsetDateTime originalAt, UUID grantedBy,
                            String topic, UUID webActor, String primaryTitle, String secondaryTitle,
                            String secondaryUrl, String researchId, boolean recheckRequired, boolean reprintAuthorized,
                            String originalAuthor, String imageCredit, String coverKind, boolean publishAllowed) {
        UUID operator() { return web() ? webActor : grantedBy; }
        Topic subject() { return Topic.valueOf(topic); }
        boolean web() { return webActor!=null; }
        NewsIntelligence.Research research() {
            return new NewsIntelligence.Research(title, category, originalAt, evidence,
                    new NewsIntelligence.Hit(primaryTitle,url),
                    secondaryUrl==null ? null : new NewsIntelligence.Hit(secondaryTitle,secondaryUrl),
                    researchId,recheckRequired);
        }
    }
    private static final Logger LOG = LoggerFactory.getLogger(SelectionWorker.class);
    static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");
    private final SelectionDesk desk;
    private final ContentOpsService ops;
    private final TransactionTemplate tx;
    private final JdbcClient db;

    public SelectionWorker(SelectionDesk desk, ContentOpsService ops, TransactionTemplate tx) {
        this.desk = desk;
        this.ops = ops;
        this.tx = tx;
        db = desk.database();
    }

    boolean searchOne() {
        if (!desk.ready()) return false;
        var query = db.sql("""
                UPDATE content_news_query SET started_at=?
                WHERE (slot,ordinal)=(SELECT slot,ordinal FROM content_news_query
                  WHERE started_at IS NULL AND slot>=? ORDER BY slot,web_actor IS NULL,ordinal LIMIT 1 FOR UPDATE SKIP LOCKED)
                RETURNING slot,ordinal,topic,query,web_actor,publish_allowed
                """).params(desk.now(),desk.now().minusHours(2)).query(Search.class).optional();
        if (query.isEmpty()) return false;
        var job = query.get();
        var sites = job.webActor != null ? List.<Site>of() : db.sql("""
                SELECT id,domain FROM content_news_source WHERE revoked_at IS NULL AND expires_at>?
                ORDER BY domain
                """).param(desk.now()).query(Site.class).list();
        boolean success = false;
        try {
            if (job.webActor!=null) {
                if (desk.web().permitted(job.webActor, desk.managers())) {
                    desk.intelligence().research(job.query).ifPresent(item -> desk.web().add(desk,job.webActor,
                            NewsSelectionPolicy.Topic.valueOf(job.topic),item,job.publishAllowed));
                    success = true;
                }
            } else if (!sites.isEmpty()) {
                // 每批只算一次。按小时取模会令间隔四小时的定时任务反复命中同一组。
                int groups = (sites.size()+24)/25;
                long prior = groups == 1 ? 0 : db.sql(
                        "SELECT count(*) FROM content_news_query WHERE ordinal=0 AND slot<?")
                        .param(job.slot).query(Long.class).single();
                int start = Math.floorMod(prior,groups) * 25;
                var group = sites.subList(start, Math.min(sites.size(),start+25));
                List<NewsIntelligence.Hit> hits = desk.intelligence().search(job.query,group.stream().map(Site::domain).toList());
                for (var hit:hits) saveLead(job,group,hit);
                success = true;
            }
        } catch (RuntimeException failure) {
            LOG.warn("资讯检索未完成，时段 {} 序号 {}，{}",job.slot,job.ordinal,failure.getClass().getSimpleName());
        }
        db.sql("UPDATE content_news_query SET completed_at=?,success=? WHERE slot=? AND ordinal=?")
                .params(desk.now(),success,job.slot,job.ordinal).update();
        return true;
    }

    private void saveLead(Search job, List<Site> sites, NewsIntelligence.Hit hit) {
        if (hit==null || hit.url()==null || hit.title()==null || hit.title().isBlank()
                || hit.title().length()>120 || !NewsSelectionPolicy.allowed(hit.title())) return;
        try {
            String host = URI.create(hit.url()).getHost();
            var source = sites.stream().filter(site -> site.domain.equalsIgnoreCase(host)).findFirst();
            if (source.isEmpty()) return;
            var url = NewsSelectionPolicy.link(hit.url(),source.get().domain);
            var title = hit.title().strip();
            // 同来源撤权时不再写入，晚到的搜索结果不能自动写成文章。
            db.sql("""
                    INSERT INTO content_news_selection(id,source_id,topic,title,title_key,url,state,created_at,publish_allowed)
                    SELECT ?,id,?,?,?,?,'FOUND',?,? FROM content_news_source
                    WHERE id=? AND revoked_at IS NULL AND expires_at>? ON CONFLICT DO NOTHING
                    """).params(UUID.randomUUID(),job.topic,title,SelectionDesk.key(title),url,desk.now(),
                    job.publishAllowed && desk.autoPublish(),source.get().id,desk.now()).update();
        } catch (IllegalArgumentException ignored) {
            // 不接受模型返回的非规范链接，不影响本次检索中其它符合条件的线索。
        }
    }

    boolean processOne() {
        if (!desk.ready()) return false;
        var task = db.sql("""
                UPDATE content_news_selection SET state='PROCESSING',claim=?,claimed_at=?
                WHERE id=(SELECT s.id FROM content_news_selection s WHERE s.state='READY'
                    AND (s.mode<>'WEB' OR NOT EXISTS (
                      SELECT 1 FROM content_news_selection p WHERE p.mode='LICENSED'
                        AND p.state IN ('READY','PROCESSING') AND (p.reprint_authorized OR p.image_authorized)
                        AND (p.title_key=s.title_key OR p.url IN (s.url,s.secondary_url))))
                  ORDER BY s.reprint_authorized DESC,s.image_authorized DESC,
                    (s.original_at>=?) DESC,s.created_at,s.id LIMIT 1 FOR UPDATE SKIP LOCKED)
                RETURNING id,claim,source_id,title,url,evidence,cover_url,category,original_at,granted_by,
                          topic,web_actor,primary_title,secondary_title,secondary_url,research_id,
                          recheck_required,reprint_authorized,original_author,image_credit,cover_kind,publish_allowed
                """).params(UUID.randomUUID(),desk.now(),desk.now().minusDays(NewsSelectionPolicy.PRIORITY_DAYS))
                .query(Material.class).optional();
        if (task.isEmpty()) return false;
        var m = task.get();
        try {
            review(m);
        } catch (RuntimeException failure) {
            LOG.warn("稿件 {} 处理失败，{}，尚未发布",m.id,failure.getClass().getSimpleName());
            stop(m,"服务异常或结果不完整，未发布");
        }
        return true;
    }

    void cleanup() {
        db.sql("""
                UPDATE content_news_selection SET state='BLOCKED',claim=NULL,reason='处理超时，未发布'
                WHERE state='PROCESSING' AND claimed_at < ?
                """).param(desk.now().minusMinutes(15)).update();
    }

    private boolean usable(Material m) {
        if ((m.coverUrl != null && !desk.media().isUploadedUrl(m.coverUrl,false))
                || !NewsSelectionPolicy.allowed(m.title) || !NewsSelectionPolicy.allowed(m.evidence)
                || m.originalAt.isBefore(desk.now().minusDays(NewsSelectionPolicy.LOOKBACK_DAYS))
                || m.originalAt.isAfter(desk.now())) return false;
        if (m.web()) return WebSelection.valid(m.research(),desk.now()) && desk.web().permitted(m.webActor,desk.managers())
                && (m.coverUrl == null || desk.web().allowsTheme(m.subject(),m.coverUrl));
        return desk.authorized(m.grantedBy) && desk.web().active(m.grantedBy) && db.sql("""
                SELECT EXISTS(SELECT 1 FROM content_news_source WHERE id=? AND revoked_at IS NULL AND expires_at>?)
                """).params(m.sourceId,desk.now()).query(Boolean.class).single();
    }

    private void review(Material m) {
        if (m.web() && m.recheckRequired) {
            stop(m,"旧任务需按原规则另行复核，未发布，请重新检索其他候选");
            return;
        }
        if (!usable(m)) {
            stop(m,"授权、素材、时效或内容范围不符合要求");
            return;
        }
        if (db.sql("""
                SELECT EXISTS(SELECT 1 FROM content_news_selection WHERE published_at IS NOT NULL
                   AND (title_key=? OR url IN (?,?) OR secondary_url IN (?,?)))
                """).params(SelectionDesk.key(m.title),m.url,Objects.toString(m.secondaryUrl,""),
                        m.url,Objects.toString(m.secondaryUrl,"")).query(Boolean.class).single()) {
            stop(m,"与已有稿件重复");
            return;
        }
        var ai = desk.intelligence();
        Draft draft = m.reprintAuthorized ? new Draft(m.title,m.evidence) : NewsBriefPreparation.compose(ai,m.evidence,m.web());
        if (draft == null) {
            stop(m,"简讯格式或事实与材料不符");
            return;
        }
        if (!usable(m)) {
            stop(m,"来源、账号或素材已失效");
            return;
        }
        Picture picture = m.coverUrl==null && !m.web() ? selectTheme(m) : new Picture(m.coverUrl,m.coverKind);
        if (picture == null) {
            stop(m,"已选封面核验失败，未发布");
            return;
        }
        // 署名、事实、出处与实际选用的封面一次送审。终审不通过不能再改稿、换图或删图。
        var research = m.web() ? m.research() : null;
        var review = new FinalReview(draft,m.evidence,m.category,
                research == null ? new Hit(m.title,m.url) : research.primary(),
                research == null ? null : research.secondary(),m.originalAuthor,m.imageCredit,
                picture.url(),m.reprintAuthorized,m.originalAt);
        Check receipt = ai.reviewFinal(review);
        if (receipt == null || !receipt.passed() || receipt.issue()!=null || receipt.traceId()==null
                || receipt.traceId().isBlank() || receipt.traceId().length()>180 || receipt.traceId().equals(m.researchId)) {
            stop(m,"终稿审核未通过或回执无效");
            return;
        }
        tx.executeWithoutResult(status -> publish(m,draft,receipt,picture));
    }

    private Picture selectTheme(Material m) {
        String url = desk.web().selectTheme(m.subject(),m.operator());
        if (url == null) return new Picture(null,null);
        if (!desk.media().isUploadedUrl(url,false) || !desk.web().allowsTheme(m.subject(),url)) return null;
        if (db.sql("""
                UPDATE content_news_selection SET cover_url=?,cover_kind='THEME'
                WHERE id=? AND claim=? AND state='PROCESSING' AND cover_url IS NULL AND claimed_at>=?
                """).params(url,m.id,m.claim,desk.now().minusMinutes(15)).update()!=1) throw SelectionDesk.conflict();
        return new Picture(url,"THEME");
    }

    private void stop(Material m,String reason) {
        db.sql("UPDATE content_news_selection SET state='BLOCKED',reason=?,claim=NULL WHERE id=? AND claim=?")
                .params(reason,m.id,m.claim).update();
    }

    private void publish(Material m,Draft draft,Check receipt,Picture picture) {
        var source = m.web() ? null : desk.lock(m.sourceId);
        // 同一次终审同时覆盖事实与图文安全。两列记录同一真实回执，不生成额外复核记录。
        if (db.sql("""
                UPDATE content_news_selection SET generated_title=?,summary=?,verification_id=?,moderation_id=?,
                       recheck_id=NULL,model=?
                WHERE id=? AND claim=? AND state='PROCESSING' AND claimed_at>=?
                """).params(m.reprintAuthorized ? null : draft.title(),m.reprintAuthorized ? null : draft.body(),
                        receipt.traceId(),receipt.traceId(),NewsIntelligence.REVIEW_MODEL,
                        m.id,m.claim,desk.now().minusMinutes(15)).update()!=1) return;
        boolean publishAllowed = m.publishAllowed && desk.autoPublish() && desk.ready();
        // 等待同日额度锁期间账号也可能失效，取得锁后再复核权限。
        if (publishAllowed) db.sql("SELECT pg_advisory_xact_lock(74225, 3)").query((rs,n) -> 1).single();
        if (!usable(m) || (picture.url()!=null && !desk.media().isUploadedUrl(picture.url(),false))
                || ("THEME".equals(picture.kind()) && !desk.web().allowsTheme(m.subject(),picture.url()))) {
            stop(m,"来源、账号或素材已失效");
            return;
        }
        if (!publishAllowed) {
            stop(m, m.publishAllowed ? "试跑通过，未开启自动发布" : "试跑通过，本稿入队时未启用自动发布");
            return;
        }
        // 只在生成文章的短事务内串行核验总限额，所有来源共用北京时间的同一日限额。
        var floor = desk.now().atZoneSameInstant(BEIJING).toLocalDate().atStartOfDay(BEIJING).toOffsetDateTime();
        if (db.sql("SELECT count(*) FROM content_news_selection WHERE published_at >= ?")
                .param(floor).query(Long.class).single() >= desk.dailyLimit()) {
            stop(m,"已达当日自动发布上限");
            return;
        }
        if (db.sql("""
                SELECT EXISTS(SELECT 1 FROM content_article WHERE title IN (?,?) AND deleted_at IS NULL)
                    OR EXISTS(SELECT 1 FROM content_news_selection WHERE published_at IS NOT NULL
                      AND (summary=? OR title_key=? OR url IN (?,?) OR secondary_url IN (?,?)))
                """).params(m.title,draft.title(),draft.body(),SelectionDesk.key(m.title),m.url,
                        Objects.toString(m.secondaryUrl,""),m.url,Objects.toString(m.secondaryUrl,"")).query(Boolean.class).single()) {
            stop(m,"与已有稿件重复");
            return;
        }
        String originalDate = m.originalAt.atZoneSameInstant(BEIJING).toLocalDate().toString();
        var blocks = new ArrayList<BlockDraft>();
        if (m.reprintAuthorized) blocks.add(paragraph("授权转载 · 原作者 "+m.originalAuthor));
        else blocks.add(paragraph(m.web() ? "本文由 AI 根据公开资料生成" : "摘要由 AI 生成"));
        if (m.imageCredit != null) blocks.add(paragraph("原图来源 "+m.imageCredit));
        appendText(blocks,draft.body());
        blocks.add(paragraph(m.web() ? "主要资料发布日期 "+originalDate : "原文日期 "+originalDate+" · "+source.name()));
        blocks.add(paragraph(m.url));
        if (m.web() && m.secondaryUrl != null) blocks.add(paragraph(m.secondaryUrl));
        var news = m.web() ? new NewsSettings(m.category,"公开资料 · AI 生成",false,null)
                : new NewsSettings(m.category,source.name()+(m.reprintAuthorized ? " · 授权转载" : " · AI 生成摘要"),
                        false,source.expiresAt());
        var article = new ArticleDraft("KNOWLEDGE",draft.title(),new AuthorDraft("PLATFORM",null,"人人低空"),
                null,picture.url(),false,blocks,List.of(),news);
        var actor = new Operator(m.operator(),"资讯自动发布");
        var saved = ops.createArticle(article,actor);
        if (picture.url() == null) {
            // 封面豁免只交给本次认领且已审过的选稿，绑定、发布和状态转换同事务完成。
            if (db.sql("""
                    UPDATE content_news_selection SET article_id=?
                    WHERE id=? AND claim=? AND state='PROCESSING' AND article_id IS NULL
                        AND cover_url IS NULL AND cover_kind IS NULL AND NOT image_authorized
                    """).params(saved.articleId(),m.id,m.claim).update()!=1) throw SelectionDesk.conflict();
            ops.publishSelectedText(saved.articleId(),saved.version(),m.claim,actor);
        } else {
            ops.publishArticle(saved.articleId(),saved.version(),null,actor);
        }
        if (db.sql("""
                UPDATE content_news_selection SET state='PUBLISHED',published_at=?,article_id=?,claim=NULL
                WHERE id=? AND claim=?
                """).params(desk.now(),saved.articleId(),m.id,m.claim).update()!=1) throw SelectionDesk.conflict();
    }

    private static void appendText(List<BlockDraft> blocks, String body) {
        for (int start=0;start<body.length();) {
            int end=Math.min(start+ContentOpsService.MAX_BLOCK_TEXT,body.length());
            if (end<body.length()) {
                if (Character.isHighSurrogate(body.charAt(end-1))) end--;
                int newline=body.lastIndexOf('\n',end-1);
                if (newline>start+250) end=newline+1;
            }
            String text=body.substring(start,end);
            if (!text.isBlank()) blocks.add(paragraph(text));
            start=end;
        }
    }

    private static BlockDraft paragraph(String text) {
        return new BlockDraft("PARAGRAPH",text,List.of(),null,null,null);
    }
}
