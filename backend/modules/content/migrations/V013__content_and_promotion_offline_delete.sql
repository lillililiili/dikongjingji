-- Allow soft-deleting offline discovery content (articles, videos, topics) and offline/expired home promotions.
CREATE OR REPLACE VIEW content_ops_article AS
SELECT a.*, (a.status IN ('DRAFT', 'OFFLINE')
    AND NOT EXISTS (SELECT 1 FROM content_topic_item i JOIN content_topic t ON t.id = i.topic_id
                    WHERE i.item_type = 'ARTICLE' AND i.item_id = a.id AND t.deleted_at IS NULL)) AS deletable
FROM content_article a WHERE a.deleted_at IS NULL;

CREATE OR REPLACE VIEW content_ops_topic AS
SELECT t.*, (t.status IN ('DRAFT', 'OFFLINE')) AS deletable
FROM content_topic t WHERE t.deleted_at IS NULL;

CREATE OR REPLACE VIEW content_home_promotion AS
SELECT s.city_code, s.id, s.sort_order, s.status, s.version, s.starts_at, s.ends_at,
       COALESCE(s.draft_content, legacy.content) AS draft,
       COALESCE(s.published_content,
           CASE WHEN s.status = 'PUBLISHED' THEN legacy.content END) AS live,
       CASE WHEN s.status = 'PUBLISHED' AND s.ends_at <= CURRENT_TIMESTAMP THEN 'EXPIRED'
            WHEN s.status = 'PUBLISHED' AND s.starts_at > CURRENT_TIMESTAMP THEN 'SCHEDULED'
            WHEN s.status = 'PUBLISHED' THEN 'LIVE' ELSE s.status END AS state,
       (s.status = 'OFFLINE'
           OR (s.status = 'PUBLISHED' AND s.ends_at <= CURRENT_TIMESTAMP)
           OR (s.status = 'DRAFT'
               AND NOT EXISTS (SELECT 1 FROM content_home_slide_change c
                   WHERE c.city_code = s.city_code AND c.slide_id = s.id AND c.status = 'PUBLISHED')
               AND s.published_content IS NULL)) AS deletable
FROM content_home_slide s
CROSS JOIN LATERAL (SELECT CASE WHEN s.target IS NOT NULL THEN jsonb_build_object(
    'layout','LEGACY','title',s.title_first || chr(10) || s.title_second,
    'description',s.description_first || chr(10) || s.description_second,'tag',s.tag,
    'actionLabel',s.action_label,'imageUrl',s.image_ref,'imageAlt',s.image_alt,'tone',s.tone,
    'focusX',50,'focusY',50,'targetType','CHANNEL','targetId',s.target,
    'startsAt',NULL,'endsAt',NULL) END AS content) legacy;
