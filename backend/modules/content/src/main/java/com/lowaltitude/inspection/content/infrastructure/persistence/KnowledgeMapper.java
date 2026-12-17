package com.lowaltitude.inspection.content.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** 只对已发布、当前城市可见的知识提供互动和首篇推荐。 */
public interface KnowledgeMapper {

    String VISIBLE_KNOWLEDGE = ContentMapper.KNOWLEDGE + " AND " + ContentMapper.VISIBLE;

    /** 写入前复核并锁住文章，避免和下线、撤稿交错。 */
    @Select("SELECT a.id FROM content_article a WHERE a.id = #{articleId} AND " + VISIBLE_KNOWLEDGE + " FOR SHARE OF a")
    UUID lockVisible(@Param("articleId") UUID articleId, @Param("cityCode") String cityCode,
                     @Param("now") OffsetDateTime now);

    @Insert("""
            INSERT INTO content_knowledge_read (article_id, account_id, last_read_at)
            VALUES (#{articleId}, #{accountId}, #{now})
            ON CONFLICT (article_id, account_id) DO UPDATE SET last_read_at = EXCLUDED.last_read_at
            WHERE content_knowledge_read.last_read_at < EXCLUDED.last_read_at
            """)
    void read(@Param("articleId") UUID articleId, @Param("accountId") UUID accountId,
              @Param("now") OffsetDateTime now);

    @Delete("DELETE FROM content_knowledge_read WHERE last_read_at < #{since}")
    int expireReads(@Param("since") OffsetDateTime since);

    @Insert("""
            INSERT INTO content_knowledge_like (article_id, account_id, liked_at)
            VALUES (#{articleId}, #{accountId}, #{now}) ON CONFLICT DO NOTHING
            """)
    void like(@Param("articleId") UUID articleId, @Param("accountId") UUID accountId,
              @Param("now") OffsetDateTime now);

    @Delete("DELETE FROM content_knowledge_like WHERE article_id = #{articleId} AND account_id = #{accountId}")
    void unlike(@Param("articleId") UUID articleId, @Param("accountId") UUID accountId);

    record Engagement(UUID articleId, long readerCount, long likeCount, boolean liked) {}

    @Select("""
            SELECT a.id AS article_id,
                   (SELECT count(*) FROM content_knowledge_read r
                     WHERE r.article_id = a.id AND r.last_read_at >= #{since}) AS reader_count,
                   (SELECT count(*) FROM content_knowledge_like l WHERE l.article_id = a.id) AS like_count,
                   EXISTS (SELECT 1 FROM content_knowledge_like l
                           WHERE l.article_id = a.id AND l.account_id = #{accountId}) AS liked
            FROM content_article a WHERE a.id = #{articleId} AND
            """ + VISIBLE_KNOWLEDGE)
    Engagement engagement(@Param("articleId") UUID articleId, @Param("cityCode") String cityCode,
                          @Param("accountId") UUID accountId, @Param("now") OffsetDateTime now,
                          @Param("since") OffsetDateTime since);

    record Candidate(UUID id, String coverUrl, OffsetDateTime publishedAt, long readers, long likes,
                     long characters, boolean structured, boolean illustrated) {}

    // 只汇总有近期互动或最近发布的候选文章正文。先汇总互动再读取正文，避免图文块和读者相乘。
    @Select("""
            WITH visible AS (
                SELECT a.id, a.cover_url, a.published_at, a.author_account_id, a.author_org_id,
                       row_number() OVER (ORDER BY a.published_at DESC, a.id DESC) AS recency
                FROM content_article a WHERE a.cover_url IS NOT NULL AND
            """ + VISIBLE_KNOWLEDGE + """
            ), events AS (
                SELECT article_id, account_id, false AS is_like FROM content_knowledge_read WHERE last_read_at >= #{since}
                UNION ALL
                SELECT article_id, account_id, true FROM content_knowledge_like WHERE liked_at >= #{since}
            ), signals AS (
                SELECT e.article_id, count(*) FILTER (WHERE NOT e.is_like) AS readers,
                       count(*) FILTER (WHERE e.is_like) AS likes
                FROM events e JOIN visible v ON v.id = e.article_id
                JOIN identity_user u ON u.id = e.account_id AND u.status = 'ACTIVE'
                WHERE v.author_account_id IS DISTINCT FROM e.account_id
                  AND NOT EXISTS (SELECT 1 FROM identity_organization_member m
                                   WHERE m.organization_id = v.author_org_id AND m.user_id = e.account_id
                                     AND m.member_status = 'ACTIVE')
                GROUP BY e.article_id
            )
            SELECT v.id, v.cover_url, v.published_at, coalesce(s.readers, 0) AS readers, coalesce(s.likes, 0) AS likes,
                   coalesce(body.characters, 0) AS characters, coalesce(body.structured, false) AS structured,
                   coalesce(body.illustrated, false) AS illustrated
            FROM visible v LEFT JOIN signals s ON s.article_id = v.id
            CROSS JOIN LATERAL (
                SELECT sum(length(regexp_replace(coalesce(b.text, details.item_text, ''), '[[:space:]]+', '', 'g'))) AS characters,
                       bool_or(b.block_type = 'TIP' AND btrim(b.text) <> ''
                               OR b.block_type IN ('STEPS', 'FACTS', 'LIST') AND details.entries >= 2) AS structured,
                       bool_or(b.block_type = 'IMAGE' AND b.image_url IS NOT NULL) AS illustrated
                FROM content_article_block b
                CROSS JOIN LATERAL (
                    SELECT count(*) AS entries, string_agg(i.title || coalesce(i.text, ''), '') AS item_text
                    FROM content_article_block_item i WHERE i.block_id = b.id
                ) details WHERE b.article_id = v.id
            ) body
            WHERE v.recency <= #{recentLimit} OR s.article_id IS NOT NULL
            """)
    List<Candidate> candidates(@Param("cityCode") String cityCode, @Param("now") OffsetDateTime now,
                               @Param("since") OffsetDateTime since, @Param("recentLimit") int recentLimit);

    @Select(ContentMapper.ARTICLE_COLUMNS + " WHERE " + VISIBLE_KNOWLEDGE + """
              AND (#{offset} = 0 OR a.id <> #{leadId})
            ORDER BY (a.id = #{leadId}) DESC, a.published_at DESC, a.id DESC
            LIMIT #{limit} OFFSET greatest(0, #{offset} - 1)
            """)
    List<ContentMapper.ArticleRow> featuredPage(@Param("cityCode") String cityCode, @Param("now") OffsetDateTime now,
                                               @Param("leadId") UUID leadId, @Param("limit") int limit,
                                               @Param("offset") int offset);
}
