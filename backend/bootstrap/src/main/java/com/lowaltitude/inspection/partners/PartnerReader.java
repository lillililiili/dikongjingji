package com.lowaltitude.inspection.partners;

import static com.lowaltitude.inspection.partners.Partner.*;
import static com.lowaltitude.inspection.partners.Partner.Error.MISSING;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.application.reservation.AesGcmSensitiveDataCipher;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class PartnerReader {
    private static final String SQL = """
            SELECT r.*,coalesce(s.name,'') AS source
            FROM partner_request r LEFT JOIN partner_resource s ON r.resource_id=s.id AND r.resource_version=s.version
            """;
    private final JdbcTemplate db;
    private final AesGcmSensitiveDataCipher cipher;

    PartnerReader(JdbcTemplate db, @Value("${INSPECTION_DATA_ENCRYPTION_BASE64_KEY}") String key) {
        this.db = db;
        cipher = new AesGcmSensitiveDataCipher(key);
    }

    String encrypt(String value) { return cipher.encrypt(value); }
    String read(ResultSet row, String field) throws SQLException { return cipher.decrypt(row.getString(field+"_ciphertext")); }

    private List<Step> history(UUID request, boolean staff) {
        return db.query("SELECT * FROM partner_progress WHERE request_id=? ORDER BY version DESC",
                (r,i) -> new Step(r.getInt("version"),r.getString("status"),read(r,"reply"),
                        staff ? read(r,"note") : null,staff ? r.getString("actor_name") : null,
                        r.getObject("updated",OffsetDateTime.class)),request);
    }

    private Lead lead(ResultSet row, boolean staff, boolean details) throws SQLException {
        UUID id = row.getObject("id",UUID.class);
        String phone = read(row,"phone");
        if (!staff || !details) phone = phone.substring(0,3)+"****"+phone.substring(7);
        return new Lead(id,row.getInt("version"),row.getString("kind"),row.getString("city_name"),
                row.getString("source"),read(row,"contact"),phone,read(row,"company"),details ? read(row,"intro") : null,
                row.getString("status"),row.getObject("updated",OffsetDateTime.class),details ? history(id,staff) : null);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    Mine mine(UUID owner, UUID focus, int page) {
        var rows = db.query(SQL+"""
                WHERE r.owner_id=? ORDER BY (r.id=?::uuid) DESC, r.updated DESC, r.id LIMIT 16 OFFSET ?
                """, (r,i) -> lead(r,false,true),owner,focus,offset(page));
        return new Mine(rows.subList(0,Math.min(rows.size(),15)),rows.size()>15);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    Lead detail(UUID id) {
        return db.query(SQL+"WHERE r.id=?",(r,i) -> lead(r,true,true),id)
                .stream().findFirst().orElseThrow(MISSING::failure);
    }

    @Transactional(readOnly = true)
    Queue search(Search search) {
        require(search!=null);
        String kind=text(search.kind(),20,false);
        require(kind.isEmpty() || BUSINESS.contains(kind) || kind.equals("城市合伙人"));
        String query=text(search.query(),80,false).toLowerCase(Locale.ROOT);
        String group=text(search.group(),12,true);
        Map<String,Integer> counts=new LinkedHashMap<>();
        for (String tab : List.of("全部","待跟进","跟进中","待补充","初审通过","暂不合作")) counts.put(tab,0);
        require(counts.containsKey(group));
        int skip=offset(search.page());
        List<Lead> items=new ArrayList<>();
        // 客户名称与电话采用随机加密。检索词只走请求体，授权检索仅保留当前页的脱敏结果。
        db.query(SQL+" WHERE (?='' OR r.kind=?) ORDER BY r.updated DESC,r.id", (RowCallbackHandler) r -> {
            if (!query.isEmpty()) {
                String match=String.join(" ",r.getString("city_name"),r.getString("source"),
                        read(r,"company"),read(r,"contact"),read(r,"phone"));
                if (!match.toLowerCase(Locale.ROOT).contains(query)) return;
            }
            String type=switch (r.getString("status")) {
                case "提交申请", "已补充" -> "待跟进";
                default -> r.getString("status");
            };
            counts.merge("全部",1,Integer::sum);
            counts.merge(type,1,Integer::sum);
            if ((group.equals("全部") || group.equals(type)) && counts.get(group)>skip && items.size()<15) {
                items.add(lead(r,true,false));
            }
        },kind,kind);
        return new Queue(items,counts);
    }
}
