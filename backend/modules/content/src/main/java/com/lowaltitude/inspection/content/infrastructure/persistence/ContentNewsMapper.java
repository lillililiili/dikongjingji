package com.lowaltitude.inspection.content.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.NewsSettings;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper.ArticleRow;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 分类与版位只改变筛选、排序，沿用文章的可见性判定。 */
public interface ContentNewsMapper {

    @Select("SELECT EXISTS(SELECT 1 FROM content_news_selection WHERE article_id=#{id})")
    boolean selectionManaged(@Param("id") UUID id);

    // 选稿通过 JDBC 绑定了新文章，核验前清除建稿时缓存的未绑定状态。
    @Options(flushCache = Options.FlushCachePolicy.TRUE)
    @Select("""
            SELECT EXISTS(SELECT 1 FROM content_news_selection s
                WHERE s.article_id=#{id} AND s.state='PROCESSING' AND s.claim=#{claim}
                  AND coalesce(s.web_actor,s.granted_by)=#{actor} AND s.cover_url IS NULL
                  AND s.cover_kind IS NULL AND NOT s.image_authorized
                  AND nullif(btrim(s.verification_id),'') IS NOT NULL
                  AND nullif(btrim(s.moderation_id),'') IS NOT NULL
                  AND (s.mode='LICENSED' OR (s.mode='WEB' AND s.verification_id <> s.research_id
                       AND ((NOT s.recheck_required AND s.recheck_id IS NULL)
                         OR (s.recheck_required AND nullif(btrim(s.recheck_id),'') IS NOT NULL
                             AND s.recheck_id NOT IN (s.research_id,s.verification_id))))))
            """)
    boolean verifiedTextSelection(@Param("id") UUID id, @Param("claim") UUID claim, @Param("actor") UUID actor);

    @Update("""
            UPDATE content_news_selection SET state='WITHDRAWN',withdrawn_by=#{actor},withdrawn_at=#{at},
                reason='运营下线' WHERE article_id=#{id} AND state='PUBLISHED'
            """)
    int recordWithdrawal(@Param("id") UUID id, @Param("actor") UUID actor, @Param("at") OffsetDateTime at);

    @Select("""
            SELECT news_category AS category, news_source AS source,
                   news_headline AS headline, news_expires_at AS expires_at
            FROM content_article WHERE id = #{id} AND kind <> 'VIDEO' AND deleted_at IS NULL
            """)
    NewsSettings settings(@Param("id") UUID id);

    // 与文章正文在同一个事务中、持有同一把行锁更新。版本和操作记录只递增一次。
    @Update("""
            UPDATE content_article SET news_category = #{news.category}, news_source = #{news.source},
                news_headline = #{news.headline}, news_expires_at = #{news.expiresAt}
            WHERE id = #{id} AND kind <> 'VIDEO' AND deleted_at IS NULL
            """)
    int save(@Param("id") UUID id, @Param("news") NewsSettings news);

    String IN_SECTION = " WHERE " + ContentMapper.VISIBLE + " AND " + ContentMapper.KNOWLEDGE
            + " AND a.news_category = #{category} ";

    @Select("SELECT count(*) FROM content_article a " + IN_SECTION)
    long count(@Param("cityCode") String city, @Param("now") OffsetDateTime now,
               @Param("category") String category);

    @Select(ContentMapper.ARTICLE_COLUMNS + IN_SECTION + """
            ORDER BY a.published_at DESC, a.id DESC LIMIT #{limit} OFFSET #{offset}
            """)
    List<ArticleRow> inCategory(@Param("cityCode") String city, @Param("now") OffsetDateTime now,
                                @Param("category") String category, @Param("limit") int limit,
                                @Param("offset") long offset);

    // 只取一条指定头条，同城优先于全国。其他候选和普通简讯仍按发布时间排列。
    String ELIGIBLE = ContentMapper.VISIBLE + " AND " + ContentMapper.KNOWLEDGE + """
              AND NOT a.sponsored AND (#{preview} OR NOT a.sample)
            """;

    @Select("""
            WITH lead AS (
                SELECT a.id FROM content_article a WHERE a.news_headline AND
            """ + ELIGIBLE + """
                ORDER BY (a.city_code IS NOT NULL) DESC, a.published_at DESC, a.id DESC LIMIT 1
            )
            """ + ContentMapper.ARTICLE_COLUMNS + " WHERE " + ELIGIBLE + """
            ORDER BY (a.id = (SELECT id FROM lead)) DESC NULLS LAST, a.published_at DESC, a.id DESC
            LIMIT #{limit}
            """)
    List<ArticleRow> spotlight(@Param("cityCode") String city, @Param("now") OffsetDateTime now,
                               @Param("preview") boolean preview, @Param("limit") int limit);

    // 预留至少一条图文和一条作品的位置。只反查已录入的商品 ID，不能凭标题关联。
    @Select(ContentMapper.ARTICLE_COLUMNS + " WHERE " + ContentMapper.VISIBLE + ContentMapper.MENTIONS + """
            ORDER BY row_number() OVER (PARTITION BY (a.kind = 'VIDEO')
                                        ORDER BY a.published_at DESC, a.id DESC),
                     a.published_at DESC, a.id DESC
            LIMIT #{limit}
            """)
    List<ArticleRow> productMedia(@Param("refType") String refType, @Param("refId") UUID refId,
                                  @Param("cityCode") String cityCode, @Param("now") OffsetDateTime now,
                                  @Param("limit") int limit);
}
