package com.lowaltitude.inspection.society;

import static com.lowaltitude.inspection.society.Society.*;
import static com.lowaltitude.inspection.society.Society.Fault.*;

import com.lowaltitude.inspection.ops.media.OpsMediaStore;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class SocietyDirectory {
    private static final String VISIBLE = """
        (m.visible and (m.kind not in ('LEADER','PERSON') or m.consent))
        """;
    private static final String FROM = """
        from content_society s
        left join platform_city pc on pc.city_code=s.city_code
        left join lateral (
            select m.id as hit_id from content_society_member m
            where m.society_id=s.id and (:ops or %s)
              and :q<>'' and strpos(lower(concat_ws(' ',m.name,m.org,m.role)),lower(:q))>0
            order by (strpos(lower(m.name),lower(:q))>0) desc,m.position,m.id limit 1
        ) hits on true
        where (:ops or s.published) and (:status='ALL' or s.published=(:status='PUBLIC'))
          and (:province='' or s.province=:province) and (:city='' or s.city_code=:city)
          and (:id='' or s.id::text=:id)
          and (:q='' or strpos(lower(concat_ws(' ',s.name,s.province,pc.city_name)),lower(:q))>0
               or hits.hit_id is not null)
        """.formatted(VISIBLE);
    private static final String LIST = """
        select s.*,coalesce(pc.city_name,'') as city,hits.hit_id,
          (strpos(lower(concat_ws(' ',s.name,s.province,pc.city_name)),lower(:q))>0) as direct
        """ + FROM + """
        order by case when :near<>'' and s.city_code=:near then 0
                      when s.province=(select province_name from platform_city where city_code=:near) then 1
                      else 2 end,s.position,s.id
        limit :size offset :start
        """;
    private static final Pattern IMAGE = Pattern.compile(
            "ops-media/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](jpg|png|webp)$");
    private final OpsMediaStore store;
    private final NamedParameterJdbcTemplate db;

    public SocietyDirectory(JdbcTemplate jdbc, OpsMediaStore store) {
        db = new NamedParameterJdbcTemplate(jdbc);
        this.store = store;
    }

    String key(String url) {
        if (url == null || url.isBlank()) return "";
        var match = IMAGE.matcher(url);
        MEDIA.require(match.find() && store.publicUrl(match.group()).equals(url));
        return match.group();
    }

    private String url(String key) { return key.isEmpty() ? "" : store.publicUrl(key); }

    private Member member(ResultSet rs, boolean ops) throws SQLException {
        return new Member(rs.getObject("id", UUID.class), Kind.valueOf(rs.getString("kind")),
                rs.getString("name"), rs.getString("role"), rs.getString("org"), rs.getString("intro"),
                url(rs.getString("logo")), ops ? rs.getBoolean("visible") : null,
                ops ? rs.getBoolean("consent") : null);
    }

    public record Filter(String q, String province, String city, String near, String status,
                         Integer page, Integer size) {}

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Page list(Filter f, UUID id, boolean ops) {
        int page = f.page() == null ? 1 : f.page();
        int size = f.size() == null ? 20 : f.size();
        String status = f.status() == null ? "ALL" : f.status();
        INVALID.require(page > 0 && size > 0 && size <= 50 && Set.of("ALL","PUBLIC","HIDDEN").contains(status));
        INVALID.require(ops || status.equals("ALL"));
        String city = clean(f.city(), 12, false), near = clean(f.near(), 12, false);
        INVALID.require((city.isEmpty() || city.matches("[0-9]{6}")) && (near.isEmpty() || near.matches("[0-9]{6}")));
        var params = Map.of("q", clean(f.q(), 60, false), "province", clean(f.province(), 50, false),
                "city", city, "near", near, "id", id == null ? "" : id.toString(), "status", status,
                "ops", ops, "size", size, "start", (long) (page - 1) * size);
        int count = Objects.requireNonNull(db.queryForObject("select count(*) " + FROM, params, Integer.class));
        var hits = new HashMap<UUID, UUID>();
        var profiles = db.query(LIST, params, (row, i) -> {
            var sid = row.getObject("id", UUID.class);
            if (!row.getBoolean("direct")) hits.put(sid, row.getObject("hit_id", UUID.class));
            return new Profile(sid, row.getString("name"), row.getString("province"), row.getString("city_code"),
                    row.getString("city"), row.getString("intro"), row.getString("contact"), url(row.getString("logo")),
                    ops ? row.getBoolean("published") : null, ops ? row.getInt("version") : null, new ArrayList<>(), null);
        });
        if (id != null) MISSING.require(!profiles.isEmpty());
        var groups = new HashMap<UUID, List<Member>>();
        profiles.forEach(p -> groups.put(p.id(), p.members()));
        var match = new HashMap<UUID, Member>();
        boolean expand = ops || id != null;
        if (!profiles.isEmpty() && (expand || !hits.isEmpty())) {
            String members = "select m.* from content_society_member m where m.society_id in (:ids)"
                    + (ops ? "" : " and " + VISIBLE)
                    + (expand ? "" : " and m.id in (:matched)") + " order by m.position,m.id";
            db.query(members, Map.of("ids",groups.keySet(), "matched",hits.values()), rs -> {
                var sid = rs.getObject("society_id", UUID.class);
                Member m = member(rs, ops);
                if (expand) groups.get(sid).add(m);
                if (m.id().equals(hits.get(sid))) match.put(sid, m);
            });
        }
        var items = profiles.stream().map(p -> new Profile(p.id(),p.name(),p.province(),p.cityCode(),p.city(),
                p.intro(),p.contact(),p.logo(),p.published(),p.version(),p.members(),match.get(p.id()))).toList();
        var cities = id != null ? List.<City>of() : db.query(ops
                ? "select city_code,city_name,province_name from platform_city where status='ACTIVE' order by city_code"
                : """
                  select distinct s.city_code,coalesce(pc.city_name,''),s.province from content_society s
                  left join platform_city pc on pc.city_code=s.city_code where s.published order by 3,1
                  """, (rs, i) -> new City(rs.getString(1), rs.getString(2), rs.getString(3)));
        return new Page(items,cities,count,page,size);
    }
}
