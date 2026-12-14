package com.lowaltitude.inspection.experience.application;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

import com.lowaltitude.inspection.experience.application.ops.VenueOpsError;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.common.OpsText;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class OnlineExperienceOpsService {
    private static final String PLAYABLE_COURSE = """
            c.delivery_mode='ONLINE' AND c.status='LISTED'
            AND NOT EXISTS (SELECT 1 FROM identity_organization o WHERE o.id=c.organization_id AND o.listing_suspended)
            AND EXISTS (SELECT 1 FROM course_lesson l WHERE l.course_id=c.id AND l.trial
                        AND (l.video_url LIKE 'https://_%' OR l.video_url LIKE '/api/v1/dev-media/videos/preview/%.mp4'))
            """;
    private static final String DELETABLE = """
            i.status IN ('DRAFT', 'OFFLINE')
            AND NOT EXISTS (SELECT 1 FROM course c WHERE c.experience_item_id = i.id AND c.deleted_at IS NULL)
            """;
    private static final String COLUMNS = """
            SELECT i.id, i.type, i.title, i.summary, i.cover_url, i.login_required, i.sort_order, i.status,
                   i.version, i.product_id, p.name AS product_name, i.trial_minutes,
                   i.video_url, c.id AS course_id, c.title AS course_name,
                   (""" + DELETABLE + ") AS deletable " + """
            FROM experience_item i
            LEFT JOIN mall_product p ON p.id=i.product_id
            LEFT JOIN course c ON c.experience_item_id=i.id AND c.deleted_at IS NULL
            """;
    private final JdbcClient db;
    public OnlineExperienceOpsService(JdbcClient db) { this.db = db; }

    public enum Type { RECORDED_DEMO, SOFTWARE_TRIAL, COURSE_TRIAL }
    public enum Status { DRAFT, PUBLISHED, OFFLINE }
    public enum Target { PRODUCT, COURSE, VIDEO }
    public record Item(UUID id, Type type, String title, String summary, String coverUrl, boolean loginRequired,
                       int sortOrder, Status status, int version, UUID productId, String productName,
                       Integer trialMinutes, String videoUrl, UUID courseId, String courseName, boolean deletable) {}
    public record Input(Type type, String title, String summary, String coverUrl, Boolean loginRequired,
                        Integer sortOrder, Status status, Integer version, UUID productId,
                        Integer trialMinutes, String videoUrl, UUID courseId, UUID previousCourseId) {}
    public record Page(List<Item> items, long total, int page, int size, boolean hasMore) {}
    public record Choice(UUID id, String name, String mediaUrl) {}

    public Page list(String keyword, Status status, Type type, int page, int size) {
        OpsText.page(page, size, 50);
        String q = Objects.toString(OpsText.keyword(keyword, 60), "");
        String where = """
                WHERE i.status <> 'DELETED' AND i.title ILIKE :q
                  AND (:status='' OR i.status=:status) AND (:type='' OR i.type=:type)
                """;
        var params = java.util.Map.of("q", "%"+q+"%", "status", Objects.toString(status,""), "type", Objects.toString(type,""));
        long total = db.sql("SELECT count(*) FROM experience_item i " + where).params(params).query(Long.class).single();
        var items = db.sql(COLUMNS + where + " ORDER BY i.sort_order, i.id LIMIT :size OFFSET :offset")
                .params(params).param("size",size).param("offset",(long)(page-1)*size).query(Item.class).list();
        return new Page(items,total,page,size,(long)page*size < total);
    }

    public List<Choice> choices(Target target, String keyword) {
        String q = Objects.toString(OpsText.keyword(keyword, 60), "");
        String sql = switch (target) {
            case PRODUCT -> "SELECT id,name,NULL::text AS media_url FROM mall_product WHERE status='PUBLISHED' AND name ILIKE :q ORDER BY name,id";
            case COURSE -> "SELECT c.id,c.title AS name,NULL::text AS media_url FROM course c WHERE "
                    + PLAYABLE_COURSE + " AND c.title ILIKE :q ORDER BY c.title,c.id";
            case VIDEO -> """
                    SELECT id,title AS name,video_url AS media_url FROM content_article
                    WHERE kind='VIDEO' AND status='PUBLISHED' AND published_at <= CURRENT_TIMESTAMP
                      AND city_code IS NOT NULL AND video_url LIKE 'https://%' AND title ILIKE :q ORDER BY title,id
                    """;
        };
        return db.sql(sql+" LIMIT 40").param("q","%"+q+"%").query(Choice.class).list();
    }

    public Item item(UUID id) {
        return db.sql(COLUMNS+" WHERE i.id=? AND i.status <> 'DELETED'").param(id)
                .query(Item.class).optional().orElseThrow(() -> new OpsException(VenueOpsError.NOT_FOUND));
    }

    @Transactional
    public void deleteDraft(UUID id, int version, OpsActor actor) {
        if (version < 0) throw new IllegalArgumentException("version must be nonnegative");
        int current = db.sql("SELECT version FROM experience_item WHERE id=? AND status <> 'DELETED' FOR UPDATE")
                .param(id).query(Integer.class).optional().orElseThrow(() -> new OpsException(VenueOpsError.NOT_FOUND));
        if (current != version) throw new OpsException(VenueOpsError.VERSION_CONFLICT);
        int changed = db.sql("""
                UPDATE experience_item i SET status='DELETED',version=version+1,updated_at=now()
                WHERE id=? AND version=? AND
                """ + DELETABLE).params(id, version).update();
        if (changed != 1) throw new OpsException(VenueOpsError.DRAFT_NOT_DELETABLE);
        db.sql("INSERT INTO experience_item_change(experience_id,version,action,operator_id,operator_name) VALUES(?,?,'DELETE',?,?)")
                .params(id, version + 1, actor.accountId(), actor.displayName()).update();
    }

    @Transactional
    public Item save(UUID id, Input input, OpsActor actor) {
        if (input == null || input.type()==null || input.status()==null || input.loginRequired()==null
                || input.sortOrder()==null || input.sortOrder()<0 || input.sortOrder()>100_000) {
            throw new IllegalArgumentException("invalid experience fields");
        }
        Item old = db.sql(COLUMNS+" WHERE i.id=? AND i.status <> 'DELETED' FOR UPDATE OF i")
                .param(id).query(Item.class).optional().orElse(null);
        if ((old == null && input.version()!=null) || old!=null && (!Objects.equals(old.version(),input.version())
                || !Objects.equals(old.courseId(),input.previousCourseId()))) {
            throw new OpsException(VenueOpsError.VERSION_CONFLICT);
        }
        if (input.type()==Type.SOFTWARE_TRIAL && (old==null || old.type()!=Type.SOFTWARE_TRIAL || input.status()==Status.PUBLISHED)) {
            throw new OpsException(VenueOpsError.SOFTWARE_TRIAL_RETIRED);
        }
        if (old == null && input.status()!=Status.DRAFT || old!=null && old.status()!=Status.DRAFT && input.status()==Status.DRAFT) {
            throw new OpsException(VenueOpsError.STATUS_CONFLICT);
        }
        String title = OpsText.required(input.title(),120,"title");
        String summary = OpsText.multiline(input.summary(),200,"summary");
        String cover = OpsText.mediaUrl(input.coverUrl(),old==null ? null : old.coverUrl(),"coverUrl");
        String video = OpsText.mediaUrl(input.videoUrl(),old==null ? null : old.videoUrl(),"videoUrl");
        if (input.trialMinutes()!=null && (input.type()!=Type.COURSE_TRIAL && input.type()!=Type.SOFTWARE_TRIAL
                || input.trialMinutes()<1 || input.trialMinutes()>43200)
                || video!=null && input.type()!=Type.RECORDED_DEMO || input.courseId()!=null && input.type()!=Type.COURSE_TRIAL) {
            throw new IllegalArgumentException("fields do not match experience type");
        }
        if (old!=null && input.type()!=old.type() && (old.status()!=Status.DRAFT || db.sql("""
                SELECT EXISTS(SELECT 1 FROM experience_record WHERE experience_id=?)
                """).param(id).query(Boolean.class).single())) throw new OpsException(VenueOpsError.STATUS_CONFLICT);
        if (input.productId()!=null && (old==null || !Objects.equals(input.productId(),old.productId()) || input.status()==Status.PUBLISHED))
            requirePublishedProduct(input.productId());

        if (input.status()==Status.PUBLISHED)
            requirePublishable(input.type(), summary, cover, video, input.productId(), input.trialMinutes(), input.courseId());
        String mutation = old==null ? """
                INSERT INTO experience_item(id,type,title,summary,cover_url,login_required,sort_order,status,
                    product_id,trial_minutes,video_url)
                VALUES(:id,:type,:title,:summary,:cover,:login,:sort,:status,:product,:minutes,:video)
                ON CONFLICT (id) DO NOTHING
                """ : """
                UPDATE experience_item SET type=:type,title=:title,summary=:summary,cover_url=:cover,
                    login_required=:login,sort_order=:sort,status=:status,product_id=:product,
                    trial_minutes=:minutes,video_url=:video,
                    version=version+1,updated_at=now() WHERE id=:id
                """;
        int written = db.sql(mutation).param("id",id).param("type",input.type().name()).param("title",title)
                .param("summary",summary).param("cover",cover).param("login",input.loginRequired())
                .param("sort",input.sortOrder()).param("status",input.status().name()).param("product",input.productId())
                .param("minutes",input.trialMinutes()).param("video",video).update();
        if (written!=1) throw new OpsException(VenueOpsError.VERSION_CONFLICT);
        if (!Objects.equals(input.previousCourseId(),input.courseId())) {
            if (input.previousCourseId()!=null) changeCourse(input.previousCourseId(),id,false,actor);
            if (input.courseId()!=null) changeCourse(input.courseId(),id,true,actor);
        }
        String action = old==null ? "CREATE" : old.status()==input.status() ? "UPDATE"
                : input.status()==Status.PUBLISHED ? "PUBLISH" : "OFFLINE";
        db.sql("INSERT INTO experience_item_change(experience_id,version,action,operator_id,operator_name) VALUES(?,?,?,?,?)")
                .params(id,old==null ? 0 : old.version()+1,action,actor.accountId(),actor.displayName()).update();
        return item(id);
    }

    // ---- 批量导入（S2-3，模板 05f）：导入工具校验完后，在它的事务里调 ----

    /** 一行线上体验项目。productId 是库里商品的 ID（导入工具已换好），可为空。 */
    public record ImportItem(String type, String title, String summary, String coverUrl, boolean loginRequired,
                             UUID productId, int sortOrder, String status) {}

    /** 写好的一个项目：按标题认出来的（或新建的）ID，新建还是更新。 */
    public record Imported(String title, UUID id, boolean created) {}

    /** 按标题找到的已有项目（锁住的那一行）。 */
    record ExistingItem(UUID id, int version, String type) {}

    /**
     * 线上体验项目没有编号，按标题对：去掉首尾空白后和库里没删除的项目标题完全相同就是同一个（几个同名时取最早建的），
     * 对上的更新，否则新建。只写模板有的列（type、title、summary、cover_url、login_required、product_id、sort_order、
     * status）。试听分钟、演示视频与课程绑定由编辑页维护；导入发布使用与编辑页相同的校验。
     * 已有项目的类型不能由导入改（和页面一样回 STATUS_CONFLICT，免得撞上按类型的约束）。
     * 每个项目在 experience_item_change 记一条 IMPORT（版本号跟着行走）。
     */
    @Transactional
    public List<Imported> importItems(List<ImportItem> items, String batchLabel, OpsActor actor) {
        if (actor == null || actor.accountId() == null) {
            throw new IllegalArgumentException("operator is required");
        }
        List<Imported> written = new java.util.ArrayList<>();
        for (ImportItem item : items) {
            Type type = OpsText.enumValue(Type.class, item.type(), "type");
            Status status = OpsText.enumValue(Status.class, item.status(), "status");
            String title = OpsText.required(item.title(), 120, "title");
            String summary = OpsText.multiline(item.summary(), 200, "summary");
            String cover = OpsText.httpsUrl(item.coverUrl(), "coverUrl");
            if (item.sortOrder() < 0 || item.sortOrder() > 100_000) {
                throw new IllegalArgumentException("sortOrder is invalid");
            }
            if (type == Type.SOFTWARE_TRIAL) throw new OpsException(VenueOpsError.SOFTWARE_TRIAL_RETIRED);
            ExistingItem old = db.sql("""
                    SELECT id, version, type FROM experience_item
                    WHERE title = :title AND status <> 'DELETED'
                    ORDER BY created_at, id LIMIT 1 FOR UPDATE
                    """).param("title", title).query(ExistingItem.class).optional().orElse(null);
            if (old != null && !type.name().equals(old.type())) {
                throw new OpsException(VenueOpsError.STATUS_CONFLICT);
            }
            if (status == Status.PUBLISHED) {
                Item previous = old == null ? null : item(old.id());
                requirePublishable(type, summary, cover, previous == null ? null : previous.videoUrl(),
                        item.productId(), previous == null ? null : previous.trialMinutes(),
                        previous == null ? null : previous.courseId());
                if (item.productId() != null) requirePublishedProduct(item.productId());
            }
            UUID id = old == null ? UUID.randomUUID() : old.id();
            var mutation = db.sql(old == null ? """
                    INSERT INTO experience_item(id,type,title,summary,cover_url,login_required,product_id,sort_order,status)
                    VALUES(:id,:type,:title,:summary,:cover,:login,:product,:sort,:status)
                    """ : """
                    UPDATE experience_item SET type=:type,title=:title,summary=:summary,cover_url=:cover,
                        login_required=:login,product_id=:product,sort_order=:sort,status=:status,
                        version=version+1,updated_at=now() WHERE id=:id AND version=:version
                    """)
                    .param("id", id).param("type", type.name()).param("title", title).param("summary", summary)
                    .param("cover", cover).param("login", item.loginRequired()).param("product", item.productId())
                    .param("sort", item.sortOrder()).param("status", status.name());
            if (old != null) {
                mutation = mutation.param("version", old.version());
            }
            if (mutation.update() != 1) {
                throw new OpsException(VenueOpsError.VERSION_CONFLICT);
            }
            db.sql("""
                    INSERT INTO experience_item_change(experience_id,version,action,operator_id,operator_name)
                    VALUES(:id,:version,'IMPORT',:operatorId,:operatorName)
                    """).param("id", id).param("version", old == null ? 0 : old.version() + 1)
                    .param("operatorId", actor.accountId()).param("operatorName", OpsText.operatorName(actor.displayName()))
                    .update();
            written.add(new Imported(title, id, old == null));
        }
        return written;
    }

    private void requirePublishable(Type type, String summary, String cover, String video, UUID product,
                                    Integer minutes, UUID course) {
        var missing = new java.util.ArrayList<String>();
        if (cover == null) missing.add("coverUrl");
        if (summary == null) missing.add("summary");
        if (type == Type.RECORDED_DEMO) {
            if (video == null || video.isBlank()) missing.add("videoUrl");
            if (product == null) missing.add("productId");
        } else if (type == Type.COURSE_TRIAL) {
            if (minutes == null) missing.add("trialMinutes");
            if (course == null || !db.sql("SELECT EXISTS (SELECT 1 FROM course c WHERE c.id=? AND " + PLAYABLE_COURSE + ")")
                    .param(course).query(Boolean.class).single()) missing.add("courseId");
        }
        if (!missing.isEmpty()) throw OpsException.incomplete(VenueOpsError.PUBLISH_INCOMPLETE, missing);
    }

    private void requirePublishedProduct(UUID product) {
        if (!db.sql("SELECT EXISTS(SELECT 1 FROM mall_product WHERE id=? AND status='PUBLISHED')")
                .param(product).query(Boolean.class).single()) throw new OpsException(VenueOpsError.PRODUCT_UNKNOWN);
    }

    private void changeCourse(UUID course, UUID item, boolean link, OpsActor actor) {
        String mutation = link
                ? "UPDATE course SET experience_item_id=:item, version=version+1, updated_at=now() WHERE id=:course AND delivery_mode='ONLINE' AND status='LISTED' AND experience_item_id IS NULL"
                : "UPDATE course SET experience_item_id=NULL, version=version+1, updated_at=now() WHERE id=:course AND experience_item_id=:item";
        if (db.sql(mutation).param("item",item).param("course",course).update()!=1) {
            throw new OpsException(VenueOpsError.VERSION_CONFLICT);
        }
        db.sql("INSERT INTO course_ops_change(course_id,action,summary,operator_id,operator_name,changed_at) VALUES(?,'UPDATE',?,?,?,now())")
                .params(course,link ? "绑定线上试听项目" : "解除线上试听项目关联",actor.accountId(),actor.displayName()).update();
    }
}
