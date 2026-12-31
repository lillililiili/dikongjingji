-- 存量数据仍为授权供稿。全网原创只记录检索依据和执行身份，不生成虚假授权。
ALTER TABLE content_news_selection
    ADD COLUMN mode varchar(10) NOT NULL DEFAULT 'LICENSED',
    ADD COLUMN secondary_url varchar(400),
    ADD COLUMN primary_title varchar(512),
    ADD COLUMN secondary_title varchar(512),
    ADD COLUMN research_id varchar(100),
    ADD COLUMN recheck_id varchar(180),
    ADD COLUMN web_actor uuid REFERENCES identity_user(id),
    ALTER COLUMN source_id DROP NOT NULL,
    DROP CONSTRAINT content_news_selection_check,
    DROP CONSTRAINT content_news_selection_url_key,
    DROP CONSTRAINT content_news_selection_title_key_key,
    ADD CONSTRAINT uq_selection_url UNIQUE(mode,url),
    ADD CONSTRAINT uq_selection_title UNIQUE(mode,title_key),
    ADD CONSTRAINT ck_selection_origin CHECK (
      (mode='LICENSED' AND source_id IS NOT NULL AND web_actor IS NULL AND secondary_url IS NULL
         AND (state NOT IN ('READY','PROCESSING','PUBLISHED') OR (granted_by IS NOT NULL AND granted_at IS NOT NULL)))
      OR
      (mode='WEB' AND source_id IS NULL AND granted_by IS NULL AND granted_at IS NULL AND web_actor IS NOT NULL
         AND secondary_url IS NOT NULL AND url<>secondary_url AND primary_title IS NOT NULL AND secondary_title IS NOT NULL
         AND research_id IS NOT NULL AND (state<>'PUBLISHED' OR recheck_id IS NOT NULL))
    ),
    ADD CONSTRAINT ck_selection_material CHECK (
      state NOT IN ('READY','PROCESSING','PUBLISHED') OR
      (original_at IS NOT NULL AND evidence IS NOT NULL AND cover_url IS NOT NULL AND category IS NOT NULL)
    );

ALTER TABLE content_news_query ADD COLUMN web_actor uuid REFERENCES identity_user(id);
CREATE TABLE content_news_web_cover (
    topic varchar(16) PRIMARY KEY CHECK (topic IN ('LOW_ALTITUDE','DRONE','ROBOT')),
    url varchar(500) NOT NULL
);
