package com.lowaltitude.inspection.content.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.activity.infrastructure.persistence.ActivityCatalogMapper;
import com.lowaltitude.inspection.experience.infrastructure.persistence.ExperienceCatalogMapper;
import com.lowaltitude.inspection.infrastructure.persistence.InspectionServiceCatalogMapper;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogMapper;
import com.lowaltitude.inspection.proservice.infrastructure.persistence.ProServiceMapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** 运营选择器与已发布轮播使用同一个查询。各业务目录仍拥有各自的上架与可见条件。 */
public interface PromotionTargetMapper {
    record Query(String cityCode, String shelf, UUID id, String keyword, OffsetDateTime now, OffsetDateTime venueEnd) {}
    record Row(UUID id, String name, String imageUrl, String kind) {}

    @Select("SELECT service_status FROM platform_city WHERE city_code = #{cityCode} AND status = 'ACTIVE'")
    String cityStatus(@Param("cityCode") String cityCode);

    String TARGETS = "<script>SELECT target.id, target.name, target.cover_url AS image_url, target.kind FROM ( ";
    String FIND_OR_SEARCH = """
            ) target
            <where>
              <if test="id != null">AND target.id = #{id}</if>
              <if test="keyword != null">AND strpos(lower(target.name), lower(#{keyword})) > 0</if>
            </where>
            ORDER BY target.name, target.id LIMIT 30
            </script>
            """;
    String ALL_MERCHANTS = "<bind name=\"merchantId\" value=\"null\"/>";

    @Select(TARGETS + ALL_MERCHANTS + "<bind name=\"category\" value=\"'ALL'\"/>" + """
            SELECT p.id, p.name, p.cover_url, p.sale_mode AS kind
            """ + MallCatalogMapper.CITY_PRODUCTS + FIND_OR_SEARCH)
    List<Row> products(Query query);

    @Select("<script>" + ALL_MERCHANTS + "SELECT DISTINCT p.category " + MallCatalogMapper.CITY_PRODUCTS
            + " ORDER BY p.category</script>")
    List<String> categories(@Param("cityCode") String cityCode, @Param("shelf") String shelf,
                            @Param("category") String category);

    @Select(TARGETS + "<![CDATA[" + """
            SELECT a.id, a.title AS name, a.cover_url, a.type AS kind FROM activity a
            """ + ActivityCatalogMapper.PUBLISHED_IN_CITY + " AND EXISTS (" + ActivityCatalogMapper.OPEN_SESSION
            + """
              ) AND (a.price_mode = 'FREE' OR
                    (a.price_mode = 'PER_PERSON' AND a.price_amount_minor > 0 AND EXISTS (
                       SELECT 1 FROM trade_merchant_account pay WHERE pay.organization_id = a.organizer_id AND pay.active
                    )))
            ]]>""" + FIND_OR_SEARCH)
    List<Row> activities(Query query);

    @Select(TARGETS + "<![CDATA[" + """
            SELECT v.id, v.name, v.cover_url, 'VENUE' AS kind FROM venue v
            """ + ExperienceCatalogMapper.PUBLISHED_VENUE_IN_CITY + " AND EXISTS (SELECT 1 "
            + ExperienceCatalogMapper.OPEN_VENUE_SESSIONS + """
                AND s.starts_at < #{venueEnd}
                AND (p.price_amount_minor = 0 OR EXISTS (
                    SELECT 1 FROM trade_merchant_account pay WHERE pay.organization_id = v.operator_id AND pay.active
                ))
            )
            ]]>""" + FIND_OR_SEARCH)
    List<Row> venues(Query query);

    @Select(TARGETS + """
            SELECT service.id, service.title AS name, service.cover_url, 'INSPECTION' AS kind
            FROM inspection_service service
            """ + InspectionServiceCatalogMapper.JOIN_METRICS + """
            JOIN identity_organization provider ON provider.id = service.provider_id
              AND provider.status = 'ACTIVE' AND provider.organization_type = 'PROVIDER'
            """ + InspectionServiceCatalogMapper.VISIBLE_IN_CITY + FIND_OR_SEARCH)
    List<Row> inspectionServices(Query query);

    @Select(TARGETS + """
            SELECT s.id, s.title AS name, s.cover_url, s.type AS kind FROM pro_service s
            """ + ProServiceMapper.VISIBLE_IN_CITY + FIND_OR_SEARCH)
    List<Row> professionalServices(Query query);
}
