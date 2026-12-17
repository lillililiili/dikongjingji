-- 历史专题和改动记录保留。图文或视频下线后可删除，不再按历史专题的关联判断。
CREATE OR REPLACE VIEW content_ops_article AS
SELECT a.id, a.kind, a.title, a.author_kind, a.author_org_id, a.author_name, a.sponsored, a.city_code, a.cover_url,
       a.sample, a.status, a.published_at, a.created_at, a.updated_at, a.video_duration_seconds, a.video_orientation,
       a.video_url, a.video_caption, a.video_tags, a.video_rank, a.version, a.ever_published, a.deleted_at,
       a.status IN ('DRAFT', 'OFFLINE') AS deletable
FROM content_article a
WHERE a.deleted_at IS NULL
  AND a.author_kind <> 'USER';
