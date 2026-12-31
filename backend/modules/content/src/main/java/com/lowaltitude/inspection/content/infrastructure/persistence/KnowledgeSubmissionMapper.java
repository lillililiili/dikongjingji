package com.lowaltitude.inspection.content.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

public interface KnowledgeSubmissionMapper {
    // URL 不含控制字符。读写时使用换行作分隔符，保留图片的显示顺序。
    String EDITORIAL = """
            , category, source, original_author, source_url, proof_id, ai_generated, revision_of
            """;
    String COLUMNS = """
            SELECT id, account_id, city_code, title, cover_url, body, array_to_string(image_urls, chr(10)) AS images,
                   status, reject_reason, article_id, created_at, reviewed_at, 0 AS revision
            """ + EDITORIAL + """
            FROM content_knowledge_submission
            """;

    record Row(UUID id, UUID accountId, String cityCode, String title, String coverUrl, String body,
               String images, String status, String rejectReason, UUID articleId,
               OffsetDateTime createdAt, OffsetDateTime reviewedAt, int revision, String category, String source,
               String originalAuthor, String sourceUrl, UUID proofId, Boolean aiGenerated, UUID revisionOf) {}

    @Select(COLUMNS + "WHERE account_id = #{account} AND idempotency_key = #{key}")
    Row findByKey(@Param("account") UUID account, @Param("key") UUID key);

    @Select(COLUMNS + "WHERE id = #{id} AND status <> 'WITHDRAWN' FOR UPDATE")
    Row lock(@Param("id") UUID id);

    @Insert("""
            INSERT INTO content_knowledge_submission
              (id, account_id, city_code, title, cover_url, body, image_urls, idempotency_key, created_at,
               category, source, original_author, source_url, proof_id, ai_generated, revision_of, rights_confirmed_at)
            VALUES (#{s.id}, #{s.accountId}, #{s.cityCode}, #{s.title}, #{s.coverUrl}, #{s.body},
                    string_to_array(#{s.images}, chr(10)), #{key}, #{s.createdAt}, #{s.category}, #{s.source},
                    #{s.originalAuthor}, #{s.sourceUrl}, #{s.proofId}, #{s.aiGenerated}, #{s.revisionOf}, #{s.createdAt})
            """)
    int insert(@Param("s") Row submission, @Param("key") UUID key);

    String FILTER = """
            WHERE status <> 'WITHDRAWN'
              AND (CAST(#{account} AS uuid) IS NULL OR account_id = #{account})
              AND (CAST(#{status} AS varchar) IS NULL OR status = #{status})
            """;

    @Select("SELECT count(*) FROM content_knowledge_submission " + FILTER)
    long count(@Param("account") UUID account, @Param("status") String status);

    record ReviewFilter(UUID articleId, String keyword, String category, String source) {}

    // 关键词只能匹配审核列表已展示的署名，避免通过搜索推断账号姓名。用 strpos 做字面匹配。
    String REVIEW_FILTER = """
              AND (CAST(#{filter.articleId} AS uuid) IS NULL OR article_id = #{filter.articleId})
              AND (CAST(#{filter.category} AS varchar) IS NULL OR category = #{filter.category})
              AND (CAST(#{filter.source} AS varchar) IS NULL OR source = #{filter.source})
              AND (CAST(#{filter.keyword} AS varchar) IS NULL
                   OR strpos(lower(title), lower(#{filter.keyword})) > 0
                   OR strpos(lower(original_author), lower(#{filter.keyword})) > 0
                   OR strpos(lower(city_code), lower(#{filter.keyword})) > 0
                   OR (city_code = 'ALL' AND strpos('全国', #{filter.keyword}) > 0)
                   OR EXISTS (SELECT 1 FROM platform_city pc WHERE pc.city_code = content_knowledge_submission.city_code
                              AND strpos(lower(pc.city_name),lower(#{filter.keyword})) > 0)
                   OR strpos(lower(coalesce((
                         SELECT left(nullif(btrim(u.display_name),''),1) || '**' FROM identity_user u
                          WHERE u.id = content_knowledge_submission.account_id AND u.status = 'ACTIVE'
                      ), '用户')), lower(#{filter.keyword})) > 0)
            """;

    @Select("SELECT count(*) FROM content_knowledge_submission " + FILTER + REVIEW_FILTER)
    long filteredCount(@Param("account") UUID account, @Param("status") String status,
                       @Param("filter") ReviewFilter filter);

    @Select(COLUMNS + FILTER + REVIEW_FILTER + """
            ORDER BY CASE WHEN CAST(#{account} AS uuid) IS NOT NULL THEN created_at END DESC,
                     (status = 'PENDING') DESC,
                     CASE WHEN status = 'PENDING' THEN created_at END ASC, reviewed_at DESC, id DESC
            LIMIT #{size} OFFSET #{offset}
            """)
    List<Row> page(@Param("account") UUID account, @Param("status") String status,
                   @Param("filter") ReviewFilter filter,
                   @Param("size") int size, @Param("offset") long offset);

    @Insert("""
            INSERT INTO content_article (id, kind, title, author_kind, author_account_id, author_name,
                     city_code, cover_url, sponsored, sample, status, published_at, created_at, updated_at,
                     news_category, news_source)
            VALUES (#{article}, 'KNOWLEDGE', #{s.title}, 'USER', #{s.accountId}, #{author}, NULLIF(#{s.cityCode}, 'ALL'),
                    #{s.coverUrl}, false, false, 'PUBLISHED', #{at}, #{at}, #{at}, #{s.category}, #{label})
            """)
    int publish(@Param("s") Row row, @Param("article") UUID articleId,
                @Param("author") String authorName, @Param("at") OffsetDateTime at, @Param("label") String label);

    @Update("""
            UPDATE content_knowledge_submission SET reviewer_id = #{operator}, reviewed_at = #{at},
                status = #{status}, article_id = #{article}, reject_reason = #{reason},
                rights_checked_at = CASE WHEN #{status} = 'APPROVED' AND source IS NOT NULL THEN #{at} ELSE NULL END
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
            UPDATE content_knowledge_submission SET status = 'REMOVED', reject_reason = #{reason},
                removed_by = #{operator}, removed_at = #{at}
            WHERE id = #{id} AND status = 'APPROVED'
            """)
    int remove(@Param("id") UUID id, @Param("reason") String reason, @Param("operator") UUID operator,
               @Param("at") OffsetDateTime at);

    @Update("UPDATE content_knowledge_submission SET status = 'WITHDRAWN', withdrawn_at = #{at} WHERE id = #{id}")
    int withdraw(@Param("id") UUID id, @Param("at") OffsetDateTime at);

    @Select(COLUMNS + "WHERE account_id=#{account} AND id=#{id} AND status='REJECTED'")
    Row rejected(@Param("account") UUID account, @Param("id") UUID id);

    String DRAFTS = """
            SELECT id, account_id, city_code, title, cover_url, body, array_to_string(image_urls, chr(10)) AS images,
                   'DRAFT' AS status, NULL::text AS reject_reason, NULL::uuid AS article_id,
                   updated_at AS created_at, NULL::timestamptz AS reviewed_at, revision
            """ + EDITORIAL + """
            FROM content_knowledge_draft WHERE account_id = #{account}
            """;

    @Select(DRAFTS + "ORDER BY updated_at DESC, id")
    List<Row> drafts(@Param("account") UUID account);

    @Select(DRAFTS + "AND id = #{id}")
    Row draft(@Param("account") UUID account, @Param("id") UUID id);

    @Select("SELECT count(*) FROM content_knowledge_draft WHERE account_id = #{account}")
    int draftCount(@Param("account") UUID account);

    // 作者行锁串行化保存、删除和最终提交；版本号避免另一台设备覆盖草稿。
    @Insert("""
            INSERT INTO content_knowledge_draft
              (account_id, id, revision, updated_at, city_code, title, cover_url, body,
               image_urls, category, source, original_author, source_url, proof_id, ai_generated, revision_of)
            VALUES (#{s.accountId}, #{s.id}, #{s.revision}, #{s.createdAt}, #{s.cityCode}, #{s.title},
                    #{s.coverUrl}, #{s.body}, string_to_array(#{s.images},chr(10)), #{s.category}, #{s.source},
                    #{s.originalAuthor}, #{s.sourceUrl}, #{s.proofId}, #{s.aiGenerated}, #{s.revisionOf})
            ON CONFLICT (account_id, id) DO UPDATE SET
                revision=excluded.revision, updated_at=excluded.updated_at, city_code=excluded.city_code,
                title=excluded.title, cover_url=excluded.cover_url, body=excluded.body, image_urls=excluded.image_urls,
                category=excluded.category, source=excluded.source, original_author=excluded.original_author,
                source_url=excluded.source_url, proof_id=excluded.proof_id, ai_generated=excluded.ai_generated,
                revision_of=excluded.revision_of
            WHERE content_knowledge_draft.revision=excluded.revision-1
            """)
    int saveDraft(@Param("s") Row row);

    @Delete("""
            DELETE FROM content_knowledge_draft WHERE account_id=#{account} AND id=#{id} AND revision=#{revision}
            """)
    int deleteDraft(@Param("account") UUID account, @Param("id") UUID id, @Param("revision") int revision);

    @Insert("""
            INSERT INTO content_knowledge_proof (id, account_id, jpeg, created_at)
            VALUES (#{id}, #{account}, #{image}, #{at})
            """)
    int addProof(@Param("id") UUID id, @Param("account") UUID account,
                 @Param("image") byte[] image, @Param("at") OffsetDateTime at);

    @Select("SELECT count(*) FROM content_knowledge_proof WHERE account_id=#{account} AND created_at >= #{since}")
    int uploadsSince(@Param("account") UUID account, @Param("since") OffsetDateTime since);

    @Select("SELECT id FROM content_knowledge_proof WHERE id=#{id} AND account_id=#{account} FOR KEY SHARE")
    UUID ownedProof(@Param("id") UUID id, @Param("account") UUID account);

    // MyBatis 把直接返回 byte[] 识别为多行 byte；用单行对象保持 JDBC 的 bytea 映射。
    record ProofRow(byte[] jpeg) {}

    @Select("""
            SELECT p.jpeg FROM content_knowledge_proof p JOIN content_knowledge_submission s
              ON p.id=s.proof_id AND p.account_id=s.account_id
            WHERE s.id=#{id} AND s.status <> 'WITHDRAWN' AND s.source='LICENSED'
            """)
    ProofRow reviewProof(@Param("id") UUID submissionId);

    @Delete("""
            DELETE FROM content_knowledge_proof WHERE id IN (
                SELECT p.id FROM content_knowledge_proof p
                WHERE p.created_at < #{cutoff}
                  AND NOT EXISTS (SELECT 1 FROM content_knowledge_draft d WHERE d.proof_id=p.id)
                  AND NOT EXISTS (SELECT 1 FROM content_knowledge_submission s WHERE s.proof_id=p.id)
                ORDER BY p.created_at LIMIT 100 FOR UPDATE SKIP LOCKED
            )
            """)
    int clearUnboundProofs(@Param("cutoff") OffsetDateTime cutoff);
}
