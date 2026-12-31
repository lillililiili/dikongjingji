package com.lowaltitude.inspection.content.infrastructure.persistence;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 某个机构发布的、这个城市能看到的图文和视频（S5-2 商家主页的“内容”页签）：已发布、发布时间已到，
 * 城市相同或不分城市（知识）。只读，新的在前。
 */
public interface ContentPublisherMapper {

    String PUBLISHED = """
            FROM content_article a
            WHERE a.author_org_id = #{organizationId} AND
            """ + ContentMapper.VISIBLE;

    @Select("SELECT count(*) " + PUBLISHED)
    long countPublished(@Param("organizationId") UUID organizationId, @Param("cityCode") String cityCode,
                        @Param("now") Instant now);

    @Select("""
            SELECT a.id article_id, a.kind, a.title, a.cover_url, a.sponsored, a.sample, a.published_at
            """ + PUBLISHED + """
            ORDER BY a.published_at DESC, a.id DESC
            LIMIT #{limit}
            """)
    List<PublishedRow> findPublished(@Param("organizationId") UUID organizationId, @Param("cityCode") String cityCode,
                                     @Param("now") Instant now, @Param("limit") int limit);

    record PublishedRow(UUID articleId, String kind, String title, String coverUrl, boolean sponsored, boolean sample,
                        Instant publishedAt) {
    }
}
