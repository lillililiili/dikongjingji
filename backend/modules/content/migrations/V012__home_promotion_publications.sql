-- The editor and the customer read different snapshots of the same slide. Legacy rows stay readable in place.
ALTER TABLE content_home_slide_change ADD COLUMN operation varchar(16);

ALTER TABLE content_home_slide
    ADD COLUMN draft_content jsonb,
    ADD COLUMN published_content jsonb,
    ADD COLUMN starts_at timestamptz,
    ADD COLUMN ends_at timestamptz,
    ALTER COLUMN tag DROP NOT NULL,
    ALTER COLUMN title_first DROP NOT NULL,
    ALTER COLUMN title_second DROP NOT NULL,
    ALTER COLUMN description_first DROP NOT NULL,
    ALTER COLUMN description_second DROP NOT NULL,
    ALTER COLUMN action_label DROP NOT NULL,
    ALTER COLUMN image_ref DROP NOT NULL,
    ALTER COLUMN image_alt DROP NOT NULL,
    ALTER COLUMN tone DROP NOT NULL,
    ALTER COLUMN target DROP NOT NULL,
    ADD CHECK (draft_content IS NULL OR jsonb_typeof(draft_content) = 'object'),
    ADD CHECK (published_content IS NULL OR jsonb_typeof(published_content) = 'object'),
    ADD CHECK (draft_content IS NOT NULL OR num_nonnulls(tag,title_first,title_second,description_first,
        description_second,action_label,image_ref,image_alt,tone,target) = 10),
    ADD CHECK (starts_at IS NULL OR ends_at IS NULL OR starts_at < ends_at);

CREATE TABLE content_home_promotion_revision (
    city_code varchar(16) NOT NULL,
    slide_id varchar(48) NOT NULL,
    version integer NOT NULL,
    content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
    operator_name varchar(80) NOT NULL,
    published_at timestamptz,
    PRIMARY KEY (city_code, slide_id, version),
    FOREIGN KEY (city_code, slide_id) REFERENCES content_home_slide(city_code, id)
);

CREATE VIEW content_home_promotion AS
SELECT s.city_code, s.id, s.sort_order, s.status, s.version, s.starts_at, s.ends_at,
       COALESCE(s.draft_content, legacy.content) AS draft,
       COALESCE(s.published_content,
           CASE WHEN s.status = 'PUBLISHED' THEN legacy.content END) AS live,
       CASE WHEN s.status = 'PUBLISHED' AND s.ends_at <= CURRENT_TIMESTAMP THEN 'EXPIRED'
            WHEN s.status = 'PUBLISHED' AND s.starts_at > CURRENT_TIMESTAMP THEN 'SCHEDULED'
            WHEN s.status = 'PUBLISHED' THEN 'LIVE' ELSE s.status END AS state,
       s.status='DRAFT' AND EXISTS (SELECT 1 FROM content_home_slide_change c
           WHERE c.city_code=s.city_code AND c.slide_id=s.id AND c.version=0 AND c.status='DRAFT')
           AND NOT EXISTS (SELECT 1 FROM content_home_slide_change c
           WHERE c.city_code=s.city_code AND c.slide_id=s.id AND c.status='PUBLISHED')
           AND s.published_content IS NULL AS deletable
FROM content_home_slide s
CROSS JOIN LATERAL (SELECT CASE WHEN s.target IS NOT NULL THEN jsonb_build_object(
    'layout','LEGACY','title',s.title_first || chr(10) || s.title_second,
    'description',s.description_first || chr(10) || s.description_second,'tag',s.tag,
    'actionLabel',s.action_label,'imageUrl',s.image_ref,'imageAlt',s.image_alt,'tone',s.tone,
    'focusX',50,'focusY',50,'targetType','CHANNEL','targetId',s.target,
    'startsAt',NULL,'endsAt',NULL) END AS content) legacy;

-- Preserve the last actually displayed legacy snapshot. Earlier change records contain no reconstructable copy.
INSERT INTO content_home_promotion_revision(city_code,slide_id,version,content,operator_name,published_at)
SELECT p.city_code,p.id,p.version,p.live,COALESCE(c.operator_name,'历史发布'),c.changed_at
FROM content_home_promotion p
LEFT JOIN LATERAL (
    SELECT operator_name,changed_at FROM content_home_slide_change
    WHERE city_code=p.city_code AND slide_id=p.id AND status='PUBLISHED'
    ORDER BY version DESC LIMIT 1
) c ON TRUE
WHERE p.live IS NOT NULL;
