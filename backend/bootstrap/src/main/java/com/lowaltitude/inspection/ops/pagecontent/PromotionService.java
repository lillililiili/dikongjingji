package com.lowaltitude.inspection.ops.pagecontent;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.application.catalog.InspectionCatalogOpsError;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.common.OpsText;
import com.lowaltitude.inspection.ops.pagecontent.PromotionTargets.CityScope;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class PromotionService {
    public record Change(Integer version, String action, PromotionContent content) {}
    public record Position(String id, Integer version) {}
    public record Item(String id, String cityCode, int version, int sortOrder, String state, PromotionContent draft,
                       PromotionContent live, boolean hasDraft, boolean deletable, String issue, String targetName,
                       String liveTargetName) {}
    public record Revision(int version, Instant at, String operatorName, PromotionContent content) {}
    public record PublicSlide(String id, @com.fasterxml.jackson.annotation.JsonUnwrapped PromotionContent content) {}
    public record Feed(List<PublicSlide> items, Instant serverTime, Instant nextChangeAt) {}
    private record Timing(Instant now, Instant next) {}
    private record Row(String id, String city, int version, int order, String status, String state,
                       PromotionContent draft, PromotionContent live, boolean deletable) {}
    private static final String ROWS = "SELECT * FROM content_home_promotion";
    private static final String ORDER = " ORDER BY city_code, sort_order, id";
    private final JdbcClient db;
    private final ObjectMapper json;
    private final PromotionTargets targets;
    private final PromotionMedia media;
    private final Clock clock;

    public PromotionService(JdbcClient db, ObjectMapper json, PromotionTargets targets, PromotionMedia media, Clock clock) {
        this.db = db;
        this.json = json;
        this.targets = targets;
        this.media = media;
        this.clock = clock;
    }

    public PageContentOpsService.Page<Item> list(String city, String state, int page, int size) {
        OpsText.page(page,size,100);
        String filter = " WHERE status <> 'DELETED'";
        if (city != null && !city.isBlank()) {
            cityCode(city);
            filter += " AND city_code=:city";
        }
        if (state != null && !state.isBlank()) {
            if (!Set.of("DRAFT","LIVE","SCHEDULED","EXPIRED","OFFLINE").contains(state)) throw new IllegalArgumentException();
            filter += " AND state=:state";
        }
        var params = Map.of("city",Objects.toString(city,""),"state",Objects.toString(state,""));
        int total = db.sql("SELECT count(*) FROM content_home_promotion" + filter).params(params).query(Integer.class).single();
        var rows = db.sql(ROWS + filter + ORDER + " LIMIT :limit OFFSET :offset").params(params)
                .param("limit",size).param("offset",(long) (page-1)*size).query(this::row).list();
        return new PageContentOpsService.Page<>(describe(rows),total,page,size,(long)page*size < total);
    }

    public Item get(String city, String id) { return item(getRow(city,id),targets.cityScope(city)); }

    public List<Item> order(String city) { return describe(orderedRows(city)); }

    private List<Item> describe(List<Row> rows) {
        var scopes = new HashMap<String, CityScope>();
        return rows.stream().map(row -> item(row,scopes.computeIfAbsent(row.city(),targets::cityScope))).toList();
    }

    private List<Row> orderedRows(String city) {
        return db.sql(ROWS + " WHERE city_code=? AND state IN ('SCHEDULED','LIVE')" + ORDER)
                .param(cityCode(city)).query(this::row).list();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Feed published(String city) {
        cityCode(city);
        var timing = db.sql("""
                SELECT CURRENT_TIMESTAMP AS now, min(boundary) AS next
                FROM content_home_slide s CROSS JOIN LATERAL (VALUES (s.starts_at),(s.ends_at)) times(boundary)
                WHERE city_code=? AND status='PUBLISHED' AND boundary>CURRENT_TIMESTAMP
                """).param(city).query((rs,n) -> {
                    var next = rs.getTimestamp("next");
                    return new Timing(rs.getTimestamp("now").toInstant(), next == null ? null : next.toInstant());
                }).single();
        var rows = db.sql(ROWS + " WHERE city_code=? AND state='LIVE'"
                + " ORDER BY coalesce(live->>'pinned','false')='true' DESC, sort_order, id")
                .param(city).query(this::row).list();
        var scope = targets.cityScope(city);
        var result = new ArrayList<PublicSlide>();
        for (Row row : rows) {
            var live = row.live();
            if (live != null && media.visible(live.imageUrl()) && find(scope,live) != null) {
                result.add(new PublicSlide(row.id(),external(live)));
                if (result.size() == 12) break;
            }
        }
        return new Feed(result, timing.now(), timing.next());
    }

    public boolean displaysImage(String key) {
        return db.sql(ROWS+" WHERE state='LIVE' AND live->>'imageUrl'=?")
                .param(key).query(this::row).list().stream().anyMatch(row -> find(row.city(),row.live())!=null);
    }

    private Item item(Row row, CityScope scope) {
        var content = row.draft();
        var target = find(scope, content);
        var liveTarget = row.live() == null ? null : sameTarget(row.live(), content) ? target : find(scope,row.live());
        boolean published = row.live() != null && "PUBLISHED".equals(row.status());
        var effective = published ? row.live() : content;
        var effectiveTarget = published ? liveTarget : target;
        String issue = effective.targetId().isEmpty() ? "请选择推广对象"
                : effectiveTarget == null ? unavailable(scope,effective)
                : !media.visible(effective.imageUrl()) ? "请补充轮播图片" : null;
        return new Item(row.id(),row.city(),row.version(),row.order(),row.state(),external(content),external(row.live()),
                row.live()!=null && !row.live().equals(content),row.deletable(),issue,
                target == null ? content.title() : target.name(),
                liveTarget != null ? liveTarget.name() : row.live() == null ? null : row.live().title());
    }

    private String unavailable(CityScope scope, PromotionContent content) {
        if (!scope.selectable()) return "该城市已停用，当前无法投放轮播";
        if (!scope.localServicesOpen()) {
            return switch (content.targetType()) {
                case "PRODUCT", "CATEGORY" -> "本市尚未开通本地服务，请确认有全国配送的有效商品供给";
                default -> "本市尚未开通本地服务，可选择全国配送商品、商城或线上体验";
            };
        }
        return switch (content.targetType()) {
            case "PRODUCT" -> "商品未上架或本城市已无有效供给";
            case "ACTIVITY" -> "本城市没有可报名的活动场次";
            case "VENUE" -> "本城市没有可预约的到馆场次";
            default -> "推广对象尚未选择，或在本城市不可用";
        };
    }

    private static boolean sameTarget(PromotionContent a, PromotionContent b) {
        return a.targetType().equals(b.targetType()) && a.targetId().equals(b.targetId())
                && Objects.equals(a.startsAt(),b.startsAt());
    }

    private PromotionTargets.Option find(String city, PromotionContent content) {
        return find(targets.cityScope(city), content);
    }

    private PromotionTargets.Option find(CityScope scope, PromotionContent content) {
        if (content.targetId().isBlank()) return null;
        var now = clock.instant();
        return targets.findAt(scope,content.targetType(),content.targetId(),
                content.startsAt()!=null && content.startsAt().isAfter(now) ? content.startsAt() : now);
    }

    private PromotionContent external(PromotionContent content) {
        return content == null ? null : content.withImage(media.url(content.imageUrl()));
    }

    @Transactional
    public Item save(String city, String id, Change change, OpsActor actor) {
        lock(city);
        if (change == null || change.content()==null || !Set.of("PUBLISH","DRAFT").contains(Objects.toString(change.action(),""))) {
            throw new IllegalArgumentException("Missing promotion content or action");
        }
        Row old = id == null ? null : checked(city,id,change.version());
        var edited = change.content().normalized();
        var target = find(city,edited);
        String ref = media.storeRef(edited.imageUrl(),target,old==null ? null : old.draft().imageUrl(),
                old==null || old.live()==null ? null : old.live().imageUrl());
        return write(city,old,edited.withImage(ref),target,"PUBLISH".equals(change.action()),actor,change.action());
    }

    private Item write(String city, Row old, PromotionContent content, PromotionTargets.Option target,
                       boolean publish, OpsActor actor, String operation) {
        String id = old==null ? UUID.randomUUID().toString() : old.id();
        if (publish) {
            validatePublication(content,target);
            if (content.pinned()) checkPinned(city, id, content);
            checkCapacity(db,city,id,content.startsAt(),content.endsAt());
        }
        if (old!=null) preserveLegacyPublication(old);
        String status = publish ? "PUBLISHED" : old==null ? "DRAFT" : old.status();
        PromotionContent live = publish ? content : old==null ? null : old.live();
        String sql = old==null ? """
                INSERT INTO content_home_slide(city_code,id,draft_content,published_content,status,sort_order,starts_at,ends_at)
                VALUES(:city,:id,CAST(:draft AS jsonb),CAST(:live AS jsonb),:status,
                  (SELECT COALESCE(max(sort_order),-1)+1 FROM content_home_slide WHERE city_code=:city AND status<>'DELETED'),
                  :starts,:ends)
                """ : """
                UPDATE content_home_slide SET draft_content=CAST(:draft AS jsonb),published_content=CAST(:live AS jsonb),
                    status=:status,starts_at=:starts,ends_at=:ends,version=version+1
                WHERE city_code=:city AND id=:id AND version=:version
                """;
        var statement = db.sql(sql).param("city",city).param("id",id).param("status",status)
                .param("draft",encode(content)).param("live",encode(live))
                .param("starts",stamp(live==null?null:live.startsAt())).param("ends",stamp(live==null?null:live.endsAt()));
        int version = old==null ? 0 : old.version()+1;
        if (old!=null) statement.param("version",old.version());
        if (statement.update()!=1) throw conflict();
        audit(city,id,version,status,operation,actor);
        if (publish) {
            db.sql("""
                    INSERT INTO content_home_promotion_revision(city_code,slide_id,version,content,operator_name,published_at)
                    VALUES(?,?,?,CAST(? AS jsonb),?,CURRENT_TIMESTAMP)
                    """).params(city,id,version,encode(content),actor.displayName()).update();
        }
        return get(city,id);
    }

    // The existing city lock covers publication, restore, taking offline and changes to the slot.
    private void checkPinned(String city, String id, PromotionContent content) {
        if (content.startsAt() != null || content.endsAt() != null) {
            throw new OpsException(PromotionError.SCHEDULE);
        }
        boolean occupied = db.sql("""
                SELECT EXISTS (SELECT 1 FROM content_home_slide
                    WHERE city_code=? AND id<>? AND status='PUBLISHED' AND published_content->>'pinned'='true')
                """).params(city, id).query(Boolean.class).single();
        if (occupied) throw new OpsException(PromotionError.PINNED);
    }

    private void validatePublication(PromotionContent content, PromotionTargets.Option target) {
        if (target == null) throw new OpsException(PromotionError.TARGET);
        var missing = new ArrayList<String>();
        if (!media.visible(content.imageUrl())) missing.add("imageUrl");
        if (!"POSTER".equals(content.layout()) && content.title().isBlank()) missing.add("title");
        if (content.actionLabel().isBlank() && !"POSTER".equals(content.layout())) missing.add("actionLabel");
        if (content.imageAlt().isBlank() && "POSTER".equals(content.layout())) missing.add("imageAlt");
        if (!missing.isEmpty()) throw OpsException.incomplete(PromotionError.INCOMPLETE,missing);
        if (content.endsAt()!=null && (!content.endsAt().isAfter(clock.instant())
                || content.startsAt()!=null && !content.endsAt().isAfter(content.startsAt()))) {
            throw new OpsException(PromotionError.SCHEDULE);
        }
        media.verifyUpload(content.imageUrl());
    }

    // The caller owns the city row lock. Sum simultaneous intervals, counting touching end/start instants only once.
    static void checkCapacity(JdbcClient db, String city, String id, Instant start, Instant end) {
        var maximum = db.sql("""
                WITH bounds AS (
                    SELECT GREATEST(CAST(:start AS timestamptz),CURRENT_TIMESTAMP) AS lo,
                           COALESCE(CAST(:end AS timestamptz),'infinity'::timestamptz) AS hi
                ), windows AS (
                    SELECT greatest(coalesce(starts_at,'-infinity'::timestamptz),lo) AS lo,
                           least(coalesce(ends_at,'infinity'::timestamptz),hi) AS hi
                    FROM content_home_slide CROSS JOIN bounds
                    WHERE city_code=:city AND status='PUBLISHED' AND id<>:id
                ), events AS (
                    SELECT lo AS moment,1 AS diff FROM windows WHERE lo<hi
                    UNION ALL SELECT hi,-1 FROM windows WHERE lo<hi
                ), counts AS (
                    SELECT sum(sum(diff)) OVER (ORDER BY moment) AS n FROM events GROUP BY moment
                ) SELECT coalesce(max(n),0) FROM counts
                """).param("start",stamp(start)).param("end",stamp(end)).param("city",city).param("id",id)
                .query(Integer.class).single();
        if (maximum>=12) throw new OpsException(PromotionError.LIMIT);
    }

    @Transactional
    public Item offline(String city, String id, Integer version, OpsActor actor) {
        lock(city);
        var row = checked(city,id,version);
        if (!"PUBLISHED".equals(row.status())) throw new OpsException(PromotionError.OFFLINE);
        preserveLegacyPublication(row);
        db.sql("""
                UPDATE content_home_slide SET status='OFFLINE',version=version+1,
                    draft_content=CAST(? AS jsonb),published_content=CAST(? AS jsonb) WHERE city_code=? AND id=?
                """).params(encode(row.draft()),encode(row.live()),city,id).update();
        audit(city,id,row.version()+1,"OFFLINE","OFFLINE",actor);
        return get(city,id);
    }

    @Transactional
    public void delete(String city, String id, Integer version, OpsActor actor) {
        lock(city);
        var row = checked(city,id,version);
        if (!row.deletable()) throw new OpsException(PromotionError.NOT_DELETABLE);
        db.sql("UPDATE content_home_slide SET status='DELETED',version=version+1 WHERE city_code=? AND id=?")
                .params(city,id).update();
        audit(city,id,row.version()+1,"DELETED","DELETE",actor);
    }

    @Transactional
    public void reorder(String city, List<Position> positions, OpsActor actor) {
        lock(city);
        if (positions==null) throw new IllegalArgumentException();
        var rows = orderedRows(city);
        if (rows.size()!=positions.size()) throw new OpsException(PromotionError.ORDER);
        var byId = rows.stream().collect(Collectors.toMap(Row::id, Function.identity()));
        var seen = new HashSet<String>();
        for (int i=0;i<positions.size();i++) {
            var pos = positions.get(i);
            var row = pos==null ? null : byId.get(pos.id());
            if (row==null || !Objects.equals(row.version(),pos.version()) || !seen.add(row.id())) {
                throw new OpsException(PromotionError.ORDER);
            }
            if (row.order()==i) continue;
            db.sql("UPDATE content_home_slide SET sort_order=?,version=version+1 WHERE city_code=? AND id=?")
                    .params(i,city,row.id()).update();
            audit(city,row.id(),row.version()+1,row.status(),"ORDER",actor);
        }
    }

    @Transactional
    public Item copy(String city, String id, Integer version, String destination, OpsActor actor) {
        cityCode(city);
        cityCode(destination);
        // Lock multiple cities in stable order, including simultaneous copies in opposite directions.
        for (String code : java.util.stream.Stream.of(city,destination).distinct().sorted().toList()) lock(code);
        var source = checked(city,id,version).draft();
        var draft = new PromotionContent(source.layout(),source.title(),source.description(),source.tag(),source.actionLabel(),
                source.imageUrl(),source.imageAlt(),source.tone(),source.focusX(),source.focusY(),source.targetType(),
                source.targetId(),null,null,false);
        return write(destination,null,draft,null,false,actor,"COPY");
    }

    public List<Revision> history(String city, String id) {
        var row = getRow(city,id);
        var history = db.sql("""
                SELECT version,published_at,operator_name,content::text FROM content_home_promotion_revision
                WHERE city_code=? AND slide_id=? ORDER BY version DESC
                """).params(city,id).query((rs,n)-> {
                    Timestamp at = rs.getTimestamp("published_at");
                    return new Revision(rs.getInt("version"),at==null ? null : at.toInstant(),rs.getString("operator_name"),
                            external(decode(rs.getString("content"))));
                }).list();
        return history.isEmpty() && row.live()!=null
                ? List.of(new Revision(row.version(),null,"历史发布",external(row.live()))) : history;
    }

    private void preserveLegacyPublication(Row row) {
        if (row.live()==null) return;
        db.sql("""
                INSERT INTO content_home_promotion_revision(city_code,slide_id,version,content,operator_name)
                SELECT :city,:id,:version,CAST(:content AS jsonb),'历史发布'
                WHERE NOT EXISTS (SELECT 1 FROM content_home_promotion_revision WHERE city_code=:city AND slide_id=:id)
                """).param("city",row.city()).param("id",row.id()).param("version",row.version())
                .param("content",encode(row.live())).update();
    }

    @Transactional
    public Item restore(String city, String id, Integer version, Integer revision, OpsActor actor) {
        lock(city);
        var row = checked(city,id,version);
        preserveLegacyPublication(row);
        var content = db.sql("SELECT content::text FROM content_home_promotion_revision WHERE city_code=? AND slide_id=? AND version=?")
                .params(city,id,revision).query(String.class).optional().map(this::decode).orElseThrow(PromotionService::missing);
        return write(city,row,content,find(city,content),true,actor,"RESTORE");
    }

    private Row checked(String city, String id, Integer version) {
        var row = getRow(city,id);
        if (version==null || row.version()!=version) throw conflict();
        return row;
    }

    private Row getRow(String city, String id) {
        return db.sql(ROWS+" WHERE city_code=? AND id=? AND status<>'DELETED'").params(cityCode(city),id)
                .query(this::row).optional().orElseThrow(PromotionService::missing);
    }

    private Row row(ResultSet rs,int index) throws SQLException {
        return new Row(rs.getString("id"),rs.getString("city_code"),rs.getInt("version"),rs.getInt("sort_order"),
                rs.getString("status"),rs.getString("state"),decode(rs.getString("draft")),decode(rs.getString("live")),
                rs.getBoolean("deletable"));
    }

    private void audit(String city,String id,int version,String status,String operation,OpsActor actor) {
        db.sql("""
                INSERT INTO content_home_slide_change(city_code,slide_id,version,operator_id,operator_name,status,operation)
                VALUES(?,?,?,?,?,?,?)
                """).params(city,id,version,actor.accountId(),actor.displayName(),status,operation).update();
    }

    private void lock(String city) {
        db.sql("SELECT city_code FROM platform_city WHERE city_code=? FOR UPDATE").param(cityCode(city))
                .query(String.class).optional().orElseThrow(()->new OpsException(InspectionCatalogOpsError.CITY_UNKNOWN));
    }

    static String cityCode(String city) {
        if (city==null || !city.matches("[0-9]{6}")) throw new IllegalArgumentException("Invalid city");
        return city;
    }

    private static OpsException missing() { return new OpsException(InspectionCatalogOpsError.NOT_FOUND); }
    private static OpsException conflict() { return new OpsException(InspectionCatalogOpsError.VERSION_CONFLICT); }
    private static Timestamp stamp(Instant instant) { return instant==null ? null : Timestamp.from(instant); }
    private String encode(PromotionContent content) {
        try { return content==null ? null : json.writeValueAsString(content); }
        catch (JsonProcessingException e) { throw new IllegalStateException("Cannot encode carousel content",e); }
    }
    private PromotionContent decode(String value) {
        try { return value==null ? null : json.readValue(value,PromotionContent.class); }
        catch (JsonProcessingException e) { throw new IllegalStateException("Invalid stored carousel content",e); }
    }
}
