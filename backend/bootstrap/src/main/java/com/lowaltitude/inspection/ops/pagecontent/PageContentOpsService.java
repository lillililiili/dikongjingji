package com.lowaltitude.inspection.ops.pagecontent;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.lowaltitude.inspection.application.catalog.InspectionCatalogOpsError;
import com.lowaltitude.inspection.media.DevelopmentMediaPath;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.common.OpsText;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import com.lowaltitude.inspection.ops.media.OpsMediaStore;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class PageContentOpsService {
    private static final Pattern UPLOAD = Pattern.compile("/(ops-media/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.(?:jpg|webp|png))$");
    // Rows predating the editor may have been published without a log. Only a recorded draft creation proves origin.
    private static final String DELETABLE_SLIDE = """
            s.status='DRAFT' AND EXISTS (SELECT 1 FROM content_home_slide_change c
                WHERE c.city_code=s.city_code AND c.slide_id=s.id AND c.version=0 AND c.status='DRAFT')
            AND NOT EXISTS (SELECT 1 FROM content_home_slide_change c
                WHERE c.city_code=s.city_code AND c.slide_id=s.id AND c.status='PUBLISHED')
            """;
    private static final String SLIDES = """
            SELECT city_code, id, tag, title_first, title_second, description_first, description_second, action_label,
                   image_ref, image_alt, tone, target, status, sort_order, version,
            """ + DELETABLE_SLIDE + " AS deletable FROM content_home_slide s ";
    private final JdbcClient db;
    private final OpsMediaStore media;
    private final PromotionTargets targets;

    public PageContentOpsService(JdbcClient db, OpsMediaStore media, PromotionTargets targets) {
        this.db = db;
        this.media = media;
        this.targets = targets;
    }

    public record Page<T>(List<T> items, int total, int page, int size, boolean hasMore) {}
    public record SlideInput(String tag, String titleFirst, String titleSecond, String descriptionFirst,
                             String descriptionSecond, String actionLabel, String imageUrl, String imageAlt,
                             String tone, String target, String status, Integer sortOrder, Integer version) {}
    public record Slide(String cityCode, String id, String tag, String titleFirst, String titleSecond,
                        String descriptionFirst, String descriptionSecond, String actionLabel, String imageUrl,
                        String imageAlt, String tone, String target, String status, int sortOrder, int version, boolean deletable) {}

    public Page<Slide> slides(String city, int page, int size) {
        OpsText.page(page, size, 100);
        String code = city == null || city.isBlank() ? "" : cityCode(city);
        String filter = " WHERE status <> 'DELETED' AND draft_content IS NULL" + (code.isEmpty() ? "" : " AND city_code=:city");
        int count = db.sql("SELECT count(*) FROM content_home_slide" + filter).param("city", code)
                .query(Integer.class).single();
        var items = db.sql(SLIDES + filter + " ORDER BY city_code, sort_order, id LIMIT :limit OFFSET :start")
                .param("city", code).param("limit", size).param("start", (long)(page - 1) * size)
                .query((rs, n) -> new Slide(rs.getString("city_code"), rs.getString("id"), rs.getString("tag"),
                        rs.getString("title_first"), rs.getString("title_second"), rs.getString("description_first"),
                        rs.getString("description_second"), rs.getString("action_label"), imageUrl(rs.getString("image_ref")),
                        rs.getString("image_alt"), rs.getString("tone"), rs.getString("target"), rs.getString("status"),
                        rs.getInt("sort_order"), rs.getInt("version"), rs.getBoolean("deletable"))).list();
        return new Page<>(items, count, page, size, (long) page * size < count);
    }

    @Transactional
    public String saveSlide(String city, String id, SlideInput input, OpsActor actor) {
        lockCity(city);
        boolean adding = id == null;
        String slideId = adding ? UUID.randomUUID().toString() : id;
        if (!adding) requireLegacyEditor(city, slideId);
        String currentImage = adding ? null : db.sql("SELECT image_ref FROM content_home_slide WHERE city_code=? AND id=? AND status<>'DELETED'")
                .params(city, slideId).query(String.class).optional().orElseThrow(PageContentOpsService::missing);
        String status = adding ? "DRAFT" : choice(input.status(), Set.of("DRAFT", "PUBLISHED", "OFFLINE"), "status");
        String channel = choice(input.target(), Set.of("MALL","SERVICE","ACTIVITY","EXPERIENCE"), "target");
        if ("PUBLISHED".equals(status)) {
            if (targets.find(city,"CHANNEL",channel)==null) throw new OpsException(PromotionError.TARGET);
            PromotionService.checkCapacity(db, city, slideId, null, null);
        }
        var sql = adding ? """
                INSERT INTO content_home_slide(city_code,id,tag,title_first,title_second,description_first,
                    description_second,action_label,image_ref,image_alt,tone,target,status,sort_order)
                VALUES(:city,:id,:tag,:title1,:title2,:desc1,:desc2,:action,:image,:alt,:tone,:target,:status,:sort)
                """ : """
                UPDATE content_home_slide SET tag=:tag,title_first=:title1,title_second=:title2,
                    description_first=:desc1,description_second=:desc2,action_label=:action,image_ref=:image,
                    image_alt=:alt,tone=:tone,target=:target,status=:status,sort_order=:sort,version=version+1
                WHERE city_code=:city AND id=:id AND version=:version
                """;
        var statement = db.sql(sql).param("city", city).param("id", slideId)
                .param("tag", OpsText.required(input.tag(), 60, "tag"))
                .param("title1", OpsText.required(input.titleFirst(), 60, "titleFirst"))
                .param("title2", OpsText.required(input.titleSecond(), 60, "titleSecond"))
                .param("desc1", OpsText.required(input.descriptionFirst(), 120, "descriptionFirst"))
                .param("desc2", OpsText.required(input.descriptionSecond(), 120, "descriptionSecond"))
                .param("action", OpsText.required(input.actionLabel(), 60, "actionLabel"))
                .param("image", slideImage(input.imageUrl(), currentImage))
                .param("alt", OpsText.required(input.imageAlt(), 120, "imageAlt"))
                .param("tone", choice(input.tone(), Set.of("SKY","SUN","VIOLET","MINT"), "tone"))
                .param("target", channel)
                .param("status", status).param("sort", sort(input.sortOrder()));
        if (!adding) statement.param("version", version(input.version()));
        if (statement.update() != 1) throw conflict();
        int revision = adding ? 0 : input.version()+1;
        recordSlideChange(city, slideId, revision, status, actor);
        if ("PUBLISHED".equals(status)) {
            db.sql("""
                    INSERT INTO content_home_promotion_revision(city_code,slide_id,version,content,operator_name,published_at)
                    SELECT city_code,id,version,live,?,CURRENT_TIMESTAMP FROM content_home_promotion WHERE city_code=? AND id=?
                    """).params(actor.displayName(),city,slideId).update();
        }
        return slideId;
    }

    private record SlideRevision(int version, boolean deletable) {}

    private void requireLegacyEditor(String city, String id) {
        boolean managed = db.sql("SELECT draft_content IS NOT NULL FROM content_home_slide WHERE city_code=? AND id=? AND status<>'DELETED'")
                .params(city,id).query(Boolean.class).optional().orElseThrow(PageContentOpsService::missing);
        if (managed) throw conflict();
    }

    @Transactional
    public void deleteSlide(String city, String id, int expected, OpsActor actor) {
        lockCity(city);
        requireLegacyEditor(city, id);
        SlideRevision current = db.sql("SELECT version, " + DELETABLE_SLIDE + " AS deletable FROM content_home_slide s "
                + "WHERE city_code=? AND id=? AND status<>'DELETED' FOR UPDATE")
                .params(city, id).query(SlideRevision.class).optional().orElseThrow(PageContentOpsService::missing);
        if (current.version() != version(expected)) throw conflict();
        if (!current.deletable()) throw new OpsException(SlideError.NOT_DELETABLE);
        db.sql("UPDATE content_home_slide SET status='DELETED', version=version+1 WHERE city_code=? AND id=?")
                .params(city, id).update();
        recordSlideChange(city, id, expected + 1, "DELETED", actor);
    }

    private enum SlideError implements com.lowaltitude.inspection.ops.common.OpsError {
        NOT_DELETABLE;
        public int httpStatus() { return 409; }
        public String code() { return "OPS_SLIDE_NOT_DELETABLE"; }
        public String message() { return "仅可删除有新建记录、从未发布的轮播草稿"; }
    }

    private void recordSlideChange(String city, String id, int revision, String status, OpsActor actor) {
        db.sql("""
                INSERT INTO content_home_slide_change(city_code,slide_id,version,operator_id,operator_name,status)
                VALUES(?,?,?,?,?,?)
                """).params(city, id, revision, actor.accountId(), actor.displayName(), status).update();
    }

    public record Deliverable(String code, String title, String imageUrl) {}
    public record DeliverableImage(String imageUrl, Integer version) {}

    public List<Deliverable> deliverables(UUID serviceId) {
        return db.sql("""
                SELECT item_code AS code,title,image_url FROM inspection_service_detail_item
                WHERE service_id=? AND section_type='DELIVERABLE' AND status='ACTIVE' ORDER BY display_order,id
                """).param(serviceId).query(Deliverable.class).list();
    }

    @Transactional
    public void saveDeliverable(UUID serviceId, String code, DeliverableImage input, OpsActor actor) {
        int expected = version(input.version());
        int current = db.sql("SELECT version FROM inspection_service WHERE id=? FOR UPDATE").param(serviceId)
                .query(Integer.class).optional().orElseThrow(PageContentOpsService::missing);
        if (current != expected) throw conflict();
        Deliverable original = deliverables(serviceId).stream().filter(item -> item.code().equals(code)).findFirst()
                .orElseThrow(PageContentOpsService::missing);
        String image = OpsText.mediaUrl(input.imageUrl(), original.imageUrl(), "imageUrl");
        db.sql("""
                UPDATE inspection_service_detail_item SET image_url=?,updated_at=now(),version=version+1
                WHERE service_id=? AND section_type='DELIVERABLE' AND item_code=? AND status='ACTIVE'
                """).param(image).param(serviceId).param(code).update();
        db.sql("UPDATE inspection_service SET version=version+1,updated_at=now() WHERE id=?").param(serviceId).update();
        db.sql("""
                INSERT INTO inspection_catalog_change(subject_type,subject_id,action,summary,operator_id,operator_name,changed_at)
                VALUES('SERVICE',?,'UPDATE',?,?,?,now())
                """).params(serviceId,"更新交付样图 · "+original.title(), actor.accountId(), actor.displayName()).update();
    }

    private String slideImage(String input, String existing) {
        if (existing != null && (input != null && input.equals(imageUrl(existing)))) return existing;
        String url = OpsText.required(input,500,"imageUrl");
        Matcher match = UPLOAD.matcher(url);
        if (match.find() && url.equals(imageUrl(match.group(1)))) return match.group(1);
        throw new IllegalArgumentException("请上传平台图片作为轮播图");
    }

    private String imageUrl(String ref) {
        try {
            return DevelopmentMediaPath.matches(ref) ? ref : media.publicUrl(ref);
        } catch (OpsMediaStore.UnavailableException unavailable) {
            throw new OpsException(OpsMediaService.Error.STORE_UNAVAILABLE);
        }
    }

    private void lockCity(String city) {
        db.sql("SELECT city_code FROM platform_city WHERE city_code=? FOR UPDATE").param(cityCode(city))
                .query(String.class).optional().orElseThrow(() -> new OpsException(InspectionCatalogOpsError.CITY_UNKNOWN));
    }
    private static String cityCode(String city) {
        if (city == null || !city.matches("[0-9]{6}")) throw new IllegalArgumentException("cityCode is invalid");
        return city;
    }
    private static String choice(String value, Set<String> values, String field) {
        if (value == null || !values.contains(value)) throw new IllegalArgumentException(field+" is invalid");
        return value;
    }
    private static int version(Integer value) {
        if (value == null || value < 0) throw new IllegalArgumentException("version is required");
        return value;
    }
    private static int sort(Integer value) {
        if (value == null || value < 0) throw new IllegalArgumentException("sortOrder is invalid");
        return value;
    }
    private static OpsException missing() { return new OpsException(InspectionCatalogOpsError.NOT_FOUND); }
    private static OpsException conflict() { return new OpsException(InspectionCatalogOpsError.VERSION_CONFLICT); }
}
