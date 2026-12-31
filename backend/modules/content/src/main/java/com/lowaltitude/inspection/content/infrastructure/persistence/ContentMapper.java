package com.lowaltitude.inspection.content.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 发现页图文内容的只读查询（H1）。全部用绑定参数；“当前时间”由调用方传入。
 * 一篇内容在一个城市能看到：已发布、发布时间不晚于现在、城市是这个城市或不分城市（VISIBLE）。
 */
public interface ContentMapper {

    // 仅用户作品按账号关联公开资料。没设置昵称时仍使用投稿时的打码署名，搜索也使用同一署名。
    String AUTHOR_NAME = "CASE WHEN btrim(p.nickname) <> '' THEN p.nickname ELSE a.author_name END";
    String AUTHOR_COLUMNS = AUTHOR_NAME + " AS author_name, p.avatar_url AS author_avatar_url, p.bio AS author_bio,\n";
    String ARTICLE_FROM = """
            FROM content_article a
            LEFT JOIN content_user_profile p ON a.author_kind = 'USER' AND p.account_id = a.author_account_id
            """;

    String ARTICLE_COLUMNS = """
            SELECT a.id,
                   a.kind,
                   a.title,
                   a.author_kind,
                   a.author_org_id,
            """ + AUTHOR_COLUMNS + """
                   a.sponsored,
                   a.city_code,
                   a.cover_url,
                   a.sample,
                   a.published_at,
                   a.video_duration_seconds,
                   a.video_orientation,
                   a.news_category,
                   a.news_source,
                   CASE WHEN a.kind = 'VIDEO'
                     THEN (SELECT count(*) FROM content_video_like likes WHERE likes.video_id = a.id)
                     ELSE (SELECT count(*) FROM content_knowledge_like likes WHERE likes.article_id = a.id)
                   END AS like_count
            """ + ARTICLE_FROM;

    String VISIBLE = """
            a.status = 'PUBLISHED'
              AND a.published_at <= #{now}
              AND a.deleted_at IS NULL
              AND (a.news_expires_at IS NULL OR a.news_expires_at > #{now})
              AND (a.city_code IS NULL OR a.city_code = #{cityCode})
              AND NOT EXISTS (
                  SELECT 1
                  FROM identity_organization suspended
                  WHERE suspended.id = a.author_org_id
                    AND suspended.listing_suspended
              )
            """;

    /** 1.2.0：图文详情和相关内容只给图文。 */
    String NOT_VIDEO = """
              AND a.kind <> 'VIDEO'
            """;

    /** 历史 CASE 保留原标识和可见范围，参与知识搜索、排序和互动。 */
    String KNOWLEDGE = "a.kind IN ('KNOWLEDGE', 'CASE')";

    String FEED = "WHERE " + VISIBLE + """
              AND (CAST(#{kind} AS varchar) IS NULL OR a.kind = #{kind}
                 OR (#{kind} = 'KNOWLEDGE' AND a.kind = 'CASE'))
              AND (CAST(#{keyword} AS varchar) IS NULL
                   OR strpos(lower(regexp_replace(a.title, '[[:space:]]+', '', 'g')), #{keyword}) > 0
            """ + "       OR strpos(lower(regexp_replace(" + AUTHOR_NAME + ", '[[:space:]]+', '', 'g')), #{keyword}) > 0)\n";

    @Select("SELECT count(*) " + ARTICLE_FROM + FEED)
    long countFeed(@Param("cityCode") String cityCode, @Param("kind") String kind,
                   @Param("keyword") String keyword, @Param("now") OffsetDateTime now);

    /** 新发布的在前。 */
    @Select(ARTICLE_COLUMNS + FEED + """
            ORDER BY a.published_at DESC, a.id DESC
            LIMIT #{limit} OFFSET #{offset}
            """)
    List<ArticleRow> findFeedPage(
            @Param("cityCode") String cityCode,
            @Param("kind") String kind,
            @Param("keyword") String keyword,
            @Param("now") OffsetDateTime now,
            @Param("limit") int limit,
            @Param("offset") int offset
    );

    /** 1.2.0：视频卡片也在推荐频道里；视频频道按视频流的顺序（运营排序大的在前，再按发布时间）。 */
    @Select(ARTICLE_COLUMNS + FEED + """
            ORDER BY a.video_rank DESC, a.published_at DESC, a.id DESC
            LIMIT #{limit} OFFSET #{offset}
            """)
    List<ArticleRow> findVideoFeedPage(
            @Param("cityCode") String cityCode,
            @Param("kind") String kind,
            @Param("keyword") String keyword,
            @Param("now") OffsetDateTime now,
            @Param("limit") int limit,
            @Param("offset") int offset
    );

    // 入口视频和每条作品都必须仍在本城公开。打码名可能重名，账号只在数据库内用于关联。
    String AUTHOR_VIDEOS = """
            JOIN content_article source ON source.author_account_id = a.author_account_id
            WHERE source.id = #{videoId}
              AND source.author_kind = 'USER' AND source.kind = 'VIDEO'
              AND source.city_code = #{cityCode} AND source.status = 'PUBLISHED'
              AND source.published_at <= #{now} AND source.deleted_at IS NULL
              AND a.author_kind = 'USER' AND a.deleted_at IS NULL
            """ + " AND " + ContentVideoMapper.VISIBLE_VIDEO;

    @Select("SELECT count(*) FROM content_article a " + AUTHOR_VIDEOS)
    long countAuthorVideos(@Param("videoId") UUID videoId, @Param("cityCode") String cityCode,
                           @Param("now") OffsetDateTime now);

    @Select(ARTICLE_COLUMNS + AUTHOR_VIDEOS + """
            ORDER BY a.published_at DESC, a.id DESC
            LIMIT #{limit} OFFSET #{offset}
            """)
    List<ArticleRow> findAuthorVideos(@Param("videoId") UUID videoId, @Param("cityCode") String cityCode,
                                      @Param("now") OffsetDateTime now, @Param("limit") int limit,
                                      @Param("offset") long offset);

    /** 图文详情：视频不算，视频有自己的详情。 */
    @Select(ARTICLE_COLUMNS + "WHERE a.id = #{articleId} AND " + VISIBLE + NOT_VIDEO)
    ArticleRow findArticle(
            @Param("articleId") UUID articleId,
            @Param("cityCode") String cityCode,
            @Param("now") OffsetDateTime now
    );

    /** R6-3：“内容中提到”了这个对象的内容。 */
    String MENTIONS = """
              AND EXISTS (
                  SELECT 1
                  FROM content_article_ref r
                  WHERE r.article_id = a.id
                    AND r.ref_type = #{refType}
                    AND r.ref_id = #{refId}
              )
            """;

    /** R6-3 相关内容：提到这个对象、这个城市能看到的内容，新发布的在前，最多 limit 篇。 */
    @Select(ARTICLE_COLUMNS + "WHERE " + VISIBLE + NOT_VIDEO + MENTIONS + """
            ORDER BY a.published_at DESC, a.id DESC
            LIMIT #{limit}
            """)
    List<ArticleRow> findMentioning(
            @Param("refType") String refType,
            @Param("refId") UUID refId,
            @Param("cityCode") String cityCode,
            @Param("now") OffsetDateTime now,
            @Param("limit") int limit
    );

    @Select("""
            SELECT b.id, b.block_type, b.text, b.image_url, b.image_alt, b.image_caption
            FROM content_article_block b
            WHERE b.article_id = #{articleId}
            ORDER BY b.sort_order ASC
            """)
    List<BlockRow> findBlocks(@Param("articleId") UUID articleId);

    @Select("""
            SELECT i.block_id, i.title, i.text
            FROM content_article_block_item i
            JOIN content_article_block b ON b.id = i.block_id
            WHERE b.article_id = #{articleId}
            ORDER BY b.sort_order ASC, i.sort_order ASC
            """)
    List<BlockItemRow> findBlockItems(@Param("articleId") UUID articleId);

    @Select("""
            SELECT r.ref_type, r.ref_id, r.title
            FROM content_article_ref r
            WHERE r.article_id = #{articleId}
            ORDER BY r.sort_order ASC
            """)
    List<RefRow> findRefs(@Param("articleId") UUID articleId);

    // ---- 行 ----

    record ArticleRow(
            UUID id,
            String kind,
            String title,
            String authorKind,
            UUID authorOrgId,
            String authorName,
            String authorAvatarUrl,
            String authorBio,
            boolean sponsored,
            String cityCode,
            String coverUrl,
            boolean sample,
            OffsetDateTime publishedAt,
            // 1.2.0：视频的时长和方向；图文为空。
            Integer videoDurationSeconds,
            String videoOrientation,
            String newsCategory,
            String newsSource,
            long likeCount
    ) {
    }

    /** 1.3.0：配图块的地址、替代文字、图注；别的块为空。 */
    record BlockRow(UUID id, String blockType, String text, String imageUrl, String imageAlt, String imageCaption) {
    }

    record BlockItemRow(UUID blockId, String title, String text) {
    }

    record RefRow(String refType, UUID refId, String title) {
    }
}
