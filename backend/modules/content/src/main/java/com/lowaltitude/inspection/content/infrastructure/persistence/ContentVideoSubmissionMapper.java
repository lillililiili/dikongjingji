package com.lowaltitude.inspection.content.infrastructure.persistence;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 用户发布视频，先审后发（1.6.0，迁移 V015）：投稿的读写，审核通过时生成的视频。全部用绑定参数，“当前时间”由调用方传入。
 */
public interface ContentVideoSubmissionMapper {

    String SUBMISSION_COLUMNS = """
            SELECT s.id,
                   s.account_id,
                   s.idempotency_key,
                   s.city_code,
                   s.title,
                   s.caption,
                   s.video_url,
                   s.cover_url,
                   s.duration_seconds,
                   s.orientation,
                   s.status,
                   s.reject_reason,
                   s.video_id,
                   s.created_at,
                   s.reviewed_at,
                   s.review_mode,
                   s.review_reason
            FROM content_video_submission s
            """;

    /** 同一账号投稿排队，幂等键的查找和待审核条数在锁里做。 */
    @Select("""
            SELECT 1
            FROM (
                SELECT pg_advisory_xact_lock(hashtextextended('content-submitter:' || CAST(#{accountId} AS text), 0))
            ) locked
            """)
    Integer lockSubmitter(@Param("accountId") UUID accountId);

    @Select(SUBMISSION_COLUMNS + "WHERE s.account_id = #{accountId} AND s.idempotency_key = #{idempotencyKey}")
    SubmissionRow findByKey(@Param("accountId") UUID accountId, @Param("idempotencyKey") UUID idempotencyKey);

    @Select("SELECT count(*) FROM content_video_submission s WHERE s.account_id = #{accountId} AND s.status = 'PENDING'")
    long countPending(@Param("accountId") UUID accountId);

    @Insert("""
            INSERT INTO content_video_submission (id, account_id, idempotency_key, city_code, title, caption, video_url,
                                                  cover_url, duration_seconds, orientation, status, created_at, updated_at,
                                                  review_mode, review_reason, review_next_at)
            VALUES (#{row.id}, #{row.accountId}, #{row.idempotencyKey}, #{row.cityCode}, #{row.title}, #{row.caption},
                    #{row.videoUrl}, #{row.coverUrl}, #{row.durationSeconds}, #{row.orientation}, 'PENDING', #{at}, #{at},
                    CASE WHEN CAST(#{reason} AS varchar) IS NULL THEN 'AUTO' ELSE 'MANUAL' END, #{reason},
                    CASE WHEN CAST(#{reason} AS varchar) IS NULL THEN CAST(#{at} AS timestamptz) END)
            """)
    int insert(@Param("row") SubmissionWrite row, @Param("at") OffsetDateTime at, @Param("reason") String reason);

    // ---- 我的投稿 ----

    @Select("""
            SELECT count(*) FROM content_video_submission s
            WHERE s.account_id = #{accountId}
              AND s.status <> 'WITHDRAWN'
            """)
    long countMine(@Param("accountId") UUID accountId);

    /** 新投的在前，用户删掉的不列。 */
    @Select(SUBMISSION_COLUMNS + """
            WHERE s.account_id = #{accountId}
              AND s.status <> 'WITHDRAWN'
            ORDER BY s.created_at DESC, s.id DESC
            LIMIT #{limit} OFFSET #{offset}
            """)
    List<SubmissionRow> findMine(@Param("accountId") UUID accountId, @Param("limit") int limit, @Param("offset") int offset);

    @Select(SUBMISSION_COLUMNS + "WHERE s.id = #{id} FOR UPDATE")
    SubmissionRow lock(@Param("id") UUID id);

    // ---- 异步自动审核。短事务领取，租约内不持有行锁，实例退出后可重新领取。----

    @Select(value = """
            UPDATE content_video_submission
            SET review_claim_id = #{claimId}, review_next_at = #{leaseUntil}
            WHERE id = (
                SELECT id FROM content_video_submission
                WHERE status = 'PENDING' AND review_mode = 'AUTO' AND review_next_at <= #{at}
                ORDER BY review_next_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
            )
            RETURNING id, title, caption, video_url, cover_url, review_task_id, created_at
            """, affectData = true)
    ReviewTask claim(@Param("claimId") UUID claimId, @Param("at") OffsetDateTime at,
                     @Param("leaseUntil") OffsetDateTime leaseUntil);

    @Select(SUBMISSION_COLUMNS + """
            WHERE s.id = #{id} AND s.status = 'PENDING' AND s.review_mode = 'AUTO'
              AND s.review_claim_id = #{claimId} FOR UPDATE
            """)
    SubmissionRow lockClaim(@Param("id") UUID id, @Param("claimId") UUID claimId);

    @Update("""
            UPDATE content_video_submission
            SET review_claim_id = NULL, review_task_id = #{taskId}, review_next_at = #{nextAt}, updated_at = #{at}
            WHERE id = #{id}
            """)
    int waitForResult(@Param("id") UUID id, @Param("taskId") String taskId,
                      @Param("nextAt") OffsetDateTime nextAt, @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE content_video_submission
            SET review_mode = 'MANUAL', review_reason = #{reason}, review_claim_id = NULL,
                review_next_at = NULL, updated_at = #{at}
            WHERE id = #{id}
            """)
    int toManual(@Param("id") UUID id, @Param("reason") String reason, @Param("at") OffsetDateTime at);

    record ReviewTask(UUID id, String title, String caption, String videoUrl, String coverUrl,
                      String taskId, OffsetDateTime createdAt) {}

    // ---- 运营审核 ----

    String FOR_REVIEW = """
            WHERE (CAST(#{status} AS varchar) IS NULL OR s.status = #{status})
              AND (CAST(#{articleId} AS uuid) IS NULL OR s.video_id = #{articleId})
              AND s.status <> 'WITHDRAWN'
              AND (s.status <> 'PENDING' OR s.review_mode = 'MANUAL')
            """;

    @Select("SELECT count(*) FROM content_video_submission s " + FOR_REVIEW)
    long countForReview(@Param("status") String status, @Param("articleId") UUID articleId);

    @Select("SELECT count(*) FROM content_video_submission s WHERE s.status = 'PENDING' AND s.review_mode = 'MANUAL'")
    long countAllPending();

    /** 待审核的在前（先投的在前），其余按审核时间新的在前。用户删掉的不列。 */
    @Select(SUBMISSION_COLUMNS + FOR_REVIEW + """
            ORDER BY (s.status = 'PENDING') DESC,
                     CASE WHEN s.status = 'PENDING' THEN s.created_at END ASC,
                     s.reviewed_at DESC NULLS LAST,
                     s.id DESC
            LIMIT #{limit} OFFSET #{offset}
            """)
    List<SubmissionRow> findForReview(@Param("status") String status, @Param("articleId") UUID articleId,
                                      @Param("limit") int limit, @Param("offset") int offset);

    @Update("""
            UPDATE content_video_submission
            SET status = #{status},
                review_claim_id = NULL,
                review_next_at = NULL,
                reject_reason = #{rejectReason},
                reviewer_id = #{reviewerId},
                reviewed_at = #{at},
                video_id = #{videoId},
                updated_at = #{at}
            WHERE id = #{id}
            """)
    int review(@Param("id") UUID id, @Param("status") String status, @Param("rejectReason") String rejectReason,
               @Param("reviewerId") UUID reviewerId, @Param("videoId") UUID videoId, @Param("at") OffsetDateTime at);

    @Update("""
            UPDATE content_video_submission
            SET status = 'WITHDRAWN',
                review_claim_id = NULL,
                review_next_at = NULL,
                updated_at = #{at}
            WHERE id = #{id}
            """)
    int withdraw(@Param("id") UUID id, @Param("at") OffsetDateTime at);

    // ---- 生成的视频 ----

    /** 审核通过：生成一条已发布的视频，作者是投稿的用户（署名是打码后的显示名）。 */
    @Insert("""
            INSERT INTO content_article (id, kind, title, author_kind, author_org_id, author_account_id, author_name,
                                         sponsored, city_code, cover_url, sample, status, published_at,
                                         video_duration_seconds, video_orientation, video_url, video_caption,
                                         video_tags, video_rank, version, created_at, updated_at)
            VALUES (#{videoId}, 'VIDEO', #{row.title}, 'USER', NULL, #{row.accountId}, #{authorName},
                    false, #{row.cityCode}, #{row.coverUrl}, false, 'PUBLISHED', #{at},
                    #{row.durationSeconds}, #{row.orientation}, #{row.videoUrl}, #{row.caption},
                    NULL, 0, 0, #{at}, #{at})
            """)
    int insertVideo(@Param("videoId") UUID videoId, @Param("row") SubmissionRow row,
                    @Param("authorName") String authorName, @Param("at") OffsetDateTime at);

    /** 用户删掉或平台下线一条已发布的视频。 */
    @Update("""
            UPDATE content_article
            SET status = 'OFFLINE',
                version = version + 1,
                updated_at = #{at}
            WHERE id = #{videoId}
              AND author_kind = 'USER'
              AND status = 'PUBLISHED'
            """)
    int offlineVideo(@Param("videoId") UUID videoId, @Param("at") OffsetDateTime at);

    record SubmissionRow(
            UUID id,
            UUID accountId,
            UUID idempotencyKey,
            String cityCode,
            String title,
            String caption,
            String videoUrl,
            String coverUrl,
            int durationSeconds,
            String orientation,
            String status,
            String rejectReason,
            UUID videoId,
            OffsetDateTime createdAt,
            OffsetDateTime reviewedAt,
            String reviewMode,
            String reviewReason
    ) {
    }

    record SubmissionWrite(
            UUID id,
            UUID accountId,
            UUID idempotencyKey,
            String cityCode,
            String title,
            String caption,
            String videoUrl,
            String coverUrl,
            int durationSeconds,
            String orientation
    ) {
    }
}
