package com.lowaltitude.inspection.content.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

public interface KnowledgeSubmissionMapper {
    // URL 不含控制字符。读写时使用换行作分隔符，保留图片的显示顺序。
    String COLUMNS = """
            SELECT id, account_id, city_code, title, cover_url, body, array_to_string(image_urls, chr(10)) AS images,
                   status, reject_reason, article_id, created_at, reviewed_at
            FROM content_knowledge_submission
            """;

    record Row(UUID id, UUID accountId, String cityCode, String title, String coverUrl, String body,
               String images, String status, String rejectReason, UUID articleId,
               OffsetDateTime createdAt, OffsetDateTime reviewedAt) {}

    @Select(COLUMNS + "WHERE account_id = #{account} AND idempotency_key = #{key}")
    Row findByKey(@Param("account") UUID account, @Param("key") UUID key);

    @Select(COLUMNS + "WHERE id = #{id} AND status <> 'WITHDRAWN' FOR UPDATE")
    Row lock(@Param("id") UUID id);

    @Insert("""
            INSERT INTO content_knowledge_submission
              (id, account_id, city_code, title, cover_url, body, image_urls, idempotency_key, created_at)
            VALUES (#{s.id}, #{s.accountId}, #{s.cityCode}, #{s.title}, #{s.coverUrl}, #{s.body},
                    string_to_array(#{s.images}, chr(10)), #{key}, #{s.createdAt})
            """)
    int insert(@Param("s") Row submission, @Param("key") UUID key);

    String FILTER = """
            WHERE status <> 'WITHDRAWN'
              AND (CAST(#{account} AS uuid) IS NULL OR account_id = #{account})
              AND (CAST(#{status} AS varchar) IS NULL OR status = #{status})
            """;

    @Select("SELECT count(*) FROM content_knowledge_submission " + FILTER)
    long count(@Param("account") UUID account, @Param("status") String status);

    @Select(COLUMNS + FILTER + """
            ORDER BY CASE WHEN CAST(#{account} AS uuid) IS NOT NULL THEN created_at END DESC,
                     (status = 'PENDING') DESC,
                     CASE WHEN status = 'PENDING' THEN created_at END ASC, reviewed_at DESC, id DESC
            LIMIT #{size} OFFSET #{offset}
            """)
    List<Row> page(@Param("account") UUID account, @Param("status") String status,
                   @Param("size") int size, @Param("offset") long offset);

    @Insert("""
            INSERT INTO content_article (id, kind, title, author_kind, author_account_id, author_name,
                     city_code, cover_url, sponsored, sample, status, published_at, created_at, updated_at)
            VALUES (#{article}, 'KNOWLEDGE', #{s.title}, 'USER', #{s.accountId}, #{author}, #{s.cityCode},
                    #{s.coverUrl}, false, false, 'PUBLISHED', #{at}, #{at}, #{at})
            """)
    int publish(@Param("s") Row row, @Param("article") UUID articleId,
                @Param("author") String authorName, @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE content_knowledge_submission SET reviewer_id = #{operator}, reviewed_at = #{at},
                status = #{status}, article_id = #{article}, reject_reason = #{reason}
            WHERE id = #{id} AND status = 'PENDING'
            """)
    int review(@Param("id") UUID id, @Param("operator") UUID operator, @Param("at") OffsetDateTime at,
               @Param("status") String status, @Param("article") UUID articleId, @Param("reason") String reason);

    @Update("""
            UPDATE content_article SET status = 'OFFLINE', version = version + 1, updated_at = #{at}
            WHERE id = #{article} AND kind = 'KNOWLEDGE' AND author_kind = 'USER' AND status = 'PUBLISHED'
            """)
    int offline(@Param("article") UUID articleId, @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE content_knowledge_submission SET status = 'REMOVED', removed_by = #{operator}, removed_at = #{at}
            WHERE id = #{id} AND status = 'APPROVED'
            """)
    int remove(@Param("id") UUID id, @Param("operator") UUID operator, @Param("at") OffsetDateTime at);

    @Update("UPDATE content_knowledge_submission SET status = 'WITHDRAWN', withdrawn_at = #{at} WHERE id = #{id}")
    int withdraw(@Param("id") UUID id, @Param("at") OffsetDateTime at);
}
