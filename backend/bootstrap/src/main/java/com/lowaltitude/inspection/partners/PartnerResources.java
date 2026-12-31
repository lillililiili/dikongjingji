package com.lowaltitude.inspection.partners;

import static com.lowaltitude.inspection.partners.Partner.*;
import static com.lowaltitude.inspection.partners.Partner.Error.*;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class PartnerResources {
    private static final String LIVE = """
            r.superseded_at IS NULL AND r.status='已上架' AND r.confirmed_at IS NOT NULL
            AND r.expires >= (statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date
            AND (r.city_code='ALL' OR (r.city_code=? AND EXISTS (
                SELECT 1 FROM platform_city c WHERE c.city_code=r.city_code AND c.status='ACTIVE' AND c.service_status='OPEN')))
            """;

    private final JdbcTemplate db;

    PartnerResources(JdbcTemplate db) { this.db = db; }

    @Transactional(readOnly = true)
    Home home(String cityCode) {
        String area = text(cityCode,16,false);
        List<City> cities = db.query("""
                SELECT city_code, city_name, province_name, service_status='OPEN' AS opened
                FROM platform_city WHERE status='ACTIVE' ORDER BY opened DESC, city_pinyin,city_code
                """, (r,i) -> new City(r.getString(1),r.getString(2),r.getString(3),r.getBoolean(4)));
        List<Card> cards = db.query("""
                SELECT id,version,name,kind,city_code,summary FROM partner_resource r WHERE
                """ + LIVE + " ORDER BY updated DESC,id", (r,i) -> new Card(r.getObject(1,UUID.class), r.getInt(2),
                r.getString(3),r.getString(4),r.getString(5),r.getString(6)), area);
        return new Home(cities,cards);
    }

    // 与提交意向共用同一事务，防止在校验与落库之间被下架或更新。
    void checkLive(String cityCode, String kind, UUID resource, Integer version) {
        if (resource == null) {
            require(version == null);
            return;
        }
        require(version != null && version > 0);
        if (db.query("SELECT 1 FROM partner_resource r WHERE " + LIVE +
                " AND r.kind=? AND r.id=? AND r.version=? FOR SHARE OF r",
                (r,i) -> true,cityCode,kind,resource,version).isEmpty()) throw HIDDEN.failure();
    }

    List<Resource> list() {
        return db.query("""
                SELECT r.*,coalesce(c.city_name,r.city_code) AS city_name,
                    CASE WHEN r.status<>'已上架' THEN r.status
                      WHEN r.expires < (statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date THEN '已到期'
                      WHEN r.city_code<>'ALL' AND NOT coalesce(c.status='ACTIVE' AND c.service_status='OPEN',false)
                         THEN '城市已关闭' ELSE r.status END AS effective
                FROM partner_resource r LEFT JOIN platform_city c ON c.city_code=r.city_code
                WHERE r.superseded_at IS NULL AND r.status<>'已删除' ORDER BY r.updated DESC,r.id
                """, (r,i) -> new Resource(r.getObject("id",UUID.class),r.getInt("version"),r.getString("name"),
                        r.getString("kind"),r.getString("city_code"),r.getString("city_name"),r.getString("summary"),
                        r.getString("proof"),r.getObject("expires",LocalDate.class),r.getString("effective"),
                        r.getObject("updated",OffsetDateTime.class)));
    }

    @Transactional
    Receipt save(UUID actor, Save form) {
        require(form != null && form.status()!=null && (form.id()==null ? form.version()==0 : form.version()>0));
        boolean off = "已下架".equals(form.status());
        boolean delete = "已删除".equals(form.status());
        UUID id = form.id()==null ? UUID.randomUUID() : form.id();
        if (form.id()!=null) {
            int changed = db.update("""
                    UPDATE partner_resource SET superseded_at=clock_timestamp()
                    WHERE id=? AND version=? AND superseded_at IS NULL AND status<>'已删除'
                      AND (status='已上架')=?
                    """, id,form.version(),off);
            if (changed!=1) throw CHANGED.failure();
        }
        if (off || delete) {
            require(form.id()!=null);
            db.update("""
                    INSERT INTO partner_resource(id,version,name,kind,city_code,summary,proof,expires,status,actor_id)
                    SELECT id,version+1,name,kind,city_code,summary,proof,expires,?,?
                    FROM partner_resource WHERE id=? AND version=?
                    """,form.status(),actor,id,form.version());
        } else {
            boolean publish = "已上架".equals(form.status());
            require(Set.of("草稿","已上架").contains(form.status()) && BUSINESS.contains(text(form.kind(),20,true)));
            String code = text(form.cityCode(),16,true);
            if (!"ALL".equals(code) && db.query("""
                    SELECT 1 FROM platform_city WHERE city_code=? AND status='ACTIVE' AND service_status='OPEN' FOR SHARE
                    """, (r,i) -> true, code).isEmpty()) throw CITY.failure();
            String summary = text(form.summary(),160,false), proof = text(form.proof(),180,false);
            if (publish && (!form.confirmed() || proof.isEmpty() || summary.isEmpty() || form.expires()==null
                    || form.expires().isBefore(db.queryForObject(
                            "SELECT (statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date",LocalDate.class)))) {
                throw RESOURCE.failure();
            }
            db.update("""
                    INSERT INTO partner_resource(id,version,name,kind,city_code,summary,proof,expires,status,actor_id,confirmed_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,CASE WHEN ? THEN clock_timestamp() END)
                    """, id,form.version()+1,text(form.name(),40,true),form.kind().strip(),code,summary,proof,
                    form.expires(),form.status(),actor,publish);
        }
        return new Receipt(id,form.version()+1,form.status());
    }
}
