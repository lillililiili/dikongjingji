package com.lowaltitude.inspection.content.infrastructure.persistence;

import java.util.List;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

public interface HomeCarouselMapper {

    @Select("""
            SELECT id, live->>'tag' AS tag, split_part(live->>'title',chr(10),1) AS title_first,
                   split_part(live->>'title',chr(10),2) AS title_second,
                   split_part(live->>'description',chr(10),1) AS description_first,
                   split_part(live->>'description',chr(10),2) AS description_second,
                   live->>'actionLabel' AS action_label,live->>'imageUrl' AS image_ref,
                   live->>'imageAlt' AS image_alt,live->>'tone' AS tone,live->>'targetId' AS target
            FROM content_home_promotion p
            WHERE city_code = #{city} AND state = 'LIVE' AND live->>'targetType'='CHANNEL'
              AND live->>'layout' IN ('LEGACY','CARD')
              AND EXISTS (SELECT 1 FROM platform_city c WHERE c.city_code=p.city_code AND c.status='ACTIVE'
                          AND (c.service_status='OPEN' OR live->>'targetId' IN ('MALL','EXPERIENCE')))
            ORDER BY sort_order, id
            LIMIT 12
            """)
    List<SlideRow> published(@Param("city") String city);

    record SlideRow(String id, String tag, String titleFirst, String titleSecond,
                    String descriptionFirst, String descriptionSecond, String actionLabel,
                    String imageRef, String imageAlt, String tone, String target) {
    }
}
