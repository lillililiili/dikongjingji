package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.Circle.*;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** 详情、首页、个人页与互动命令使用相同的访问判定。只为显式写入创建圈内身份。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
class CircleReader {
    static final UUID GUEST = new UUID(0,0);
    static final String OPEN = "city.status='ACTIVE' AND city.service_status='OPEN'";
    static final String ACTIVE = "p.status='PUBLISHED' AND (p.expires_at IS NULL OR p.expires_at>now())";
    static String unblocked(String alias) {
        return """
            NOT EXISTS (SELECT 1 FROM circle_edge b WHERE b.kind='BLOCK'
                AND ((b.owner_id=:me AND b.target_id=%1$s.id) OR (b.target_id=:me AND b.owner_id=%1$s.id)))
            """.formatted(alias);
    }
    static String eligible(String alias) {
        return "NOT "+alias+".banned AND "+CircleIdentity.visible(alias)+" AND "+unblocked(alias);
    }
    static final String PUBLIC = ACTIVE+" AND cat.enabled AND (p.city_code='ALL' OR ("+OPEN+")) AND "+eligible("a");
    static final String PROFILE_FIELDS = """
            a.id AS aid, a.identity_kind, a.name, a.bio, a.equipment, a.skills, a.works, a.avatar_url,
            a.public_confirmed, a.banned, a.version AS profile_version, a.city_code AS home_code,
            (SELECT c.city_name FROM platform_city c WHERE c.city_code=a.city_code
                AND c.status='ACTIVE' AND c.service_status='OPEN') AS home_name,
            EXISTS (SELECT 1 FROM circle_edge e WHERE e.owner_id=:me AND e.kind='FOLLOW' AND e.target_id=a.id) AS following,
            EXISTS (SELECT 1 FROM circle_edge e WHERE e.owner_id=:me AND e.kind='BLOCK' AND e.target_id=a.id) AS blocked,
            (SELECT count(*) FROM circle_edge e JOIN circle_profile f ON f.id=e.owner_id
              WHERE e.target_id=a.id AND e.kind='FOLLOW' AND %1$s) AS followers,
            (SELECT count(*) FROM circle_edge e JOIN circle_profile f ON f.id=e.target_id
              WHERE e.owner_id=a.id AND e.kind='FOLLOW' AND %1$s) AS following_count,
            """.formatted(eligible("f"))+CircleIdentity.certified("a")+" AS certified ";
    static final String POST_FROM = """
             FROM circle_post p JOIN circle_profile a ON p.owner_id=a.id
             JOIN circle_category cat ON cat.code=p.category
             LEFT JOIN platform_city city ON city.city_code=p.city_code
            """;
    private static final String POST_SELECT = """
            SELECT p.*,cat.label AS category_name,CASE WHEN p.city_code='ALL' THEN '全国' ELSE city.city_name END AS city_name,
                  CASE WHEN p.status IN ('PUBLISHED','PENDING') AND p.expires_at<=now() THEN 'EXPIRED'
                       ELSE p.status END AS effective_status,
                  EXISTS(SELECT 1 FROM circle_edge e WHERE e.target_id=p.id AND e.kind='LIKE' AND e.owner_id=:me) AS liked,
                  EXISTS(SELECT 1 FROM circle_edge e WHERE e.target_id=p.id AND e.kind='FAVORITE' AND e.owner_id=:me) AS favorited,
                  (SELECT count(*) FROM circle_edge e WHERE e.target_id=p.id AND e.kind='LIKE') AS likes,
                  (SELECT count(*) FROM circle_edge e WHERE e.target_id=p.id AND e.kind='FAVORITE') AS favorites,
                  (SELECT count(*) FROM circle_comment r JOIN circle_profile writer ON r.owner_id=writer.id
                    WHERE r.post_id=p.id AND NOT r.hidden AND %s) AS comments,
                  %s
            """.formatted(eligible("writer"), PROFILE_FIELDS)+POST_FROM;
    private static final String REPLIES = "SELECT r.*, "+PROFILE_FIELDS+
            " FROM circle_comment r JOIN circle_profile a ON a.id=r.owner_id WHERE NOT r.hidden AND "+eligible("a");

    private final JdbcClient db;
    private final boolean posting;
    private final boolean chat;
    private final boolean linking;
    @Value("${crew.enabled:false}") private boolean crew;

    CircleReader(JdbcClient db, @Value(CircleGate.POSTING) boolean posting, @Value(CircleGate.CHAT) boolean chat,
                 @Value("${circle.link-enabled:false}") boolean linking) {
        this.db = db;
        this.posting = posting;
        this.chat = chat;
        this.linking = linking;
    }

    boolean chatEnabled() {
        return chat;
    }

    UUID current(CircleIdentity.Actor actor) {
        if (actor == null) return GUEST;
        return db.sql("SELECT id FROM circle_profile WHERE account_id=? AND identity_kind=?")
                .params(actor.accountId(),kind(actor)).query(UUID.class).optional().orElse(GUEST);
    }

    private static List<String> strings(ResultSet r,String field) throws SQLException {
        return Arrays.asList((String[]) r.getArray(field).getArray());
    }

    static Profile profile(ResultSet r,UUID me) throws SQLException {
        UUID id = r.getObject("aid",UUID.class);
        boolean mine = id.equals(me), pilot = "PILOT".equals(r.getString("identity_kind"));
        boolean show = r.getBoolean("public_confirmed") && (mine || !r.getBoolean("banned"));
        String city = show ? r.getString("home_name") : null;
        return new Profile(id,show ? r.getString("name") : "社区用户",show ? r.getString("avatar_url") : "",
                show ? r.getString("bio") : "",city == null ? "" : r.getString("home_code"),city == null ? "" : city,
                show ? strings(r,"skills") : List.of(),show ? r.getString("equipment") : "",
                show ? strings(r,"works") : List.of(),mine,r.getBoolean("following"),r.getBoolean("blocked"),
                pilot,pilot && r.getBoolean("certified"),pilot,r.getInt("followers"),r.getInt("following_count"),
                mine && r.getBoolean("banned"),mine ? r.getInt("profile_version") : 0);
    }

    private static Post post(ResultSet r,UUID me) throws SQLException {
        Profile author = profile(r,me);
        return new Post(r.getObject("id",UUID.class),r.getString("category"),r.getString("category_name"),
                r.getString("title"),r.getString("body"),r.getString("city_code"),r.getString("city_name"),
                strings(r,"images"),r.getString("video"),author,r.getString("effective_status"),r.getString("budget"),
                r.getString("work_time"),author.mine() ? r.getString("reason") : "",r.getObject("created_at",OffsetDateTime.class),
                r.getObject("expires_at",OffsetDateTime.class),r.getBoolean("pinned"),r.getBoolean("recommended"),
                r.getInt("likes"),r.getInt("comments"),r.getInt("favorites"),r.getBoolean("liked"),
                r.getBoolean("favorited"),author.mine(),r.getInt("version"));
    }

    private static Comment comment(ResultSet r,UUID me) throws SQLException {
        Profile author = profile(r,me);
        return new Comment(r.getObject("id",UUID.class),r.getObject("post_id",UUID.class),author,
                r.getString("body"),r.getObject("created_at",OffsetDateTime.class),r.getObject("parent_id",UUID.class),author.mine());
    }

    static int offset(int page,int size) {
        require(page>=1 && page<=10000 && size>=1 && size<=50);
        return (page-1)*size;
    }
    private static <T> List<T> take(List<T> items,int size) {
        return items.subList(0,Math.min(items.size(),size));
    }

    private Profile own(CircleIdentity.Actor actor,UUID me) {
        if (actor==null) return null;
        if (GUEST.equals(me)) return new Profile(null,"社区用户","","","","",List.of(),"",List.of(),true,
                false,false,actor.pilot(),actor.certified(),actor.pilot(),0,0,false,0);
        return member(me,me);
    }

    Profile member(UUID me,UUID id) {
        require(id!=null);
        return db.sql("SELECT "+PROFILE_FIELDS+" FROM circle_profile a WHERE a.id=:id AND (a.id=:me OR ("+eligible("a")+"))")
                .param("id",id).param("me",me).query((r,n)->profile(r,me)).optional().orElseThrow(ContentNotFoundException::new);
    }

    private static void signed(CircleIdentity.Actor actor) {
        if (actor==null) throw new ContentException(ContentException.Error.UNAUTHORIZED);
    }

    void checkCity(String city) {
        require(city!=null && city.matches("[0-9]{6}") &&
                db.sql("SELECT EXISTS (SELECT FROM platform_city city WHERE city.city_code=? AND "+OPEN+")")
                        .param(city).query(Boolean.class).single());
    }

    Feed feed(CircleIdentity.Actor actor,Filter filter,int page,int size) {
        UUID me = current(actor);
        require(Set.of("ALL","MINE","FAVORITES").contains(filter.scope()));
        if (!"ALL".equals(filter.scope()) || "FOLLOWING".equals(filter.sort())) signed(actor);
        List<Category> cats = db.sql("SELECT code,label,enabled FROM circle_category WHERE enabled ORDER BY sort_order,code")
                .query(Category.class).list();
        if (!"ALL".equals(filter.category())) require(cats.stream().anyMatch(c -> c.code().equals(filter.category())));
        if (!"ALL".equals(filter.cityCode())) checkCity(filter.cityCode());
        String order = switch (filter.sort()) {
            case "LATEST","FOLLOWING" -> "pinned DESC,";
            case "HOT" -> "pinned DESC,(comments*2+likes+favorites) DESC,";
            case "RECOMMENDED","RECOMMEND" -> "pinned DESC,recommended DESC,";
            default -> throw new IllegalArgumentException("unsupported order");
        };
        require(filter.keyword().length()<=120);
        String where = switch (filter.scope()) {
            case "MINE" -> "p.owner_id=:me AND p.status<>'DELETED'";
            case "FAVORITES" -> PUBLIC+" AND EXISTS (SELECT FROM circle_edge e WHERE e.owner_id=:me AND e.kind='FAVORITE' AND e.target_id=p.id)";
            default -> PUBLIC;
        };
        if ("FOLLOWING".equals(filter.sort())) where += " AND EXISTS (SELECT FROM circle_edge e WHERE e.owner_id=:me AND e.kind='FOLLOW' AND e.target_id=a.id)";
        var items = db.sql("SELECT * FROM ("+POST_SELECT+" WHERE "+where+"""
                 AND (:category='ALL' OR p.category=:category)
                 AND (:city='ALL' OR p.city_code IN (:city,'ALL'))
                 AND (:keyword='' OR strpos(lower(concat_ws(' ',p.title,p.body,city.city_name,cat.label,
                     CASE WHEN a.public_confirmed THEN concat_ws(' ',a.name,a.equipment,array_to_string(a.skills,' ')) END)),
                     lower(:keyword))>0)
                ) cards ORDER BY """+" "+order+"created_at DESC,id LIMIT :limit OFFSET :offset")
                .param("me",me).param("category",filter.category()).param("city",filter.cityCode())
                .param("keyword",filter.keyword().strip()).param("limit",size+1).param("offset",offset(page,size))
                .query((r,n)->post(r,me)).list();
        Profile self = own(actor,me);
        return new Feed(take(items,size),cats,self,posting && (self==null || !self.banned()),page,size,items.size()>size,
                CircleInbox.unread(db,me,chat),chat);
    }

    Home home(CircleIdentity.Actor actor,UUID id,int page,int size) {
        UUID me = current(actor);
        if (id==null) signed(actor);
        Profile profile = id==null ? own(actor,me) : member(me,id);
        var items = db.sql(POST_SELECT+" WHERE a.id=:id AND "+PUBLIC+" ORDER BY p.created_at DESC,p.id LIMIT :limit OFFSET :offset")
                .param("me",me).param("id",id==null ? me : id).param("limit",size+1).param("offset",offset(page,size))
                .query((r,n)->post(r,me)).list();
        boolean invitable = crew && actor != null && !actor.pilot() && !profile.mine() && profile.certified()
                && CircleInvitations.available(db,actor,me,id,false) != null;
        return new Home(profile,take(items,size),page,size,items.size()>size,chat,linking && profile.mine(),invitable);
    }

    People people(CircleIdentity.Actor actor,String list,int page,int size) {
        signed(actor);
        UUID me = current(actor);
        String join = switch (list) {
            case "following" -> "e.target_id=a.id AND e.owner_id=:me AND e.kind='FOLLOW'";
            case "followers" -> "e.owner_id=a.id AND e.target_id=:me AND e.kind='FOLLOW'";
            case "blocked" -> "e.target_id=a.id AND e.owner_id=:me AND e.kind='BLOCK'";
            default -> throw new IllegalArgumentException("unsupported list");
        };
        if ("blocked".equals(list)) {
            // 只保留解除所需标识和可见昵称。失效身份不能借黑名单读取原工作档案。
            var blocked=db.sql("SELECT a.id,CASE WHEN NOT a.banned AND a.public_confirmed AND "+
                    CircleIdentity.visible("a")+" THEN a.name ELSE '社区用户' END AS label FROM circle_profile a "+
                    "JOIN circle_edge e ON "+join+" ORDER BY e.created_at DESC,a.id LIMIT :limit OFFSET :offset")
                    .param("me",me).param("limit",size+1).param("offset",offset(page,size))
                    .query((r,n)->new Profile(r.getObject("id",UUID.class),r.getString("label"),"","","","",List.of(),
                            "",List.of(),false,false,true,false,false,false,0,0,false,0)).list();
            return new People(take(blocked,size),page,size,blocked.size()>size);
        }
        var items = db.sql("SELECT "+PROFILE_FIELDS+" FROM circle_profile a JOIN circle_edge e ON "+join+
                " WHERE "+eligible("a")+" ORDER BY e.created_at DESC,a.id LIMIT :limit OFFSET :offset")
                .param("me",me).param("limit",size+1).param("offset",offset(page,size)).query((r,n)->profile(r,me)).list();
        return new People(take(items,size),page,size,items.size()>size);
    }

    Post find(UUID me,UUID id,boolean allowOwned,boolean lock) {
        require(id!=null);
        String rule = allowOwned ? "p.status<>'DELETED' AND (p.owner_id=:me OR ("+PUBLIC+"))" : PUBLIC;
        return db.sql(POST_SELECT+" WHERE p.id=:id AND "+rule+(lock ? " FOR UPDATE OF p" : ""))
                .param("me",me).param("id",id).query((r,n)->post(r,me)).optional().orElseThrow(ContentNotFoundException::new);
    }

    Comment reply(UUID me,UUID id) {
        return db.sql(REPLIES+" AND r.id=:id").param("id",id).param("me",me)
                .query((r,n)->comment(r,me)).optional().orElseThrow(ContentNotFoundException::new);
    }

    Detail detail(CircleIdentity.Actor actor,UUID id,int page,int size) {
        UUID me = current(actor);
        Post post = find(me,id,true,false);
        var items = db.sql(REPLIES+" AND r.post_id=:id ORDER BY r.created_at,r.id LIMIT :limit OFFSET :offset")
                .param("me",me).param("id",id).param("limit",size+1).param("offset",offset(page,size))
                .query((r,n)->comment(r,me)).list();
        return new Detail(post,take(items,size),page,size,items.size()>size,chat);
    }
}
