-- 既有摘要授权不隐含全文转载或原图使用许可。自动供稿需与来源许可逐项取交集。
ALTER TABLE content_news_source
    ADD COLUMN allow_reprint boolean NOT NULL DEFAULT false,
    ADD COLUMN allow_original_image boolean NOT NULL DEFAULT false;

ALTER TABLE content_news_selection
    ADD COLUMN reprint_authorized boolean NOT NULL DEFAULT false,
    ADD COLUMN original_author varchar(60),
    ADD COLUMN image_authorized boolean NOT NULL DEFAULT false,
    ADD COLUMN image_credit varchar(60),
    ADD COLUMN cover_kind varchar(12),
    ADD COLUMN wanx_requested_at timestamptz,
    ADD COLUMN wanx_request_id varchar(100),
    ALTER COLUMN moderation_id TYPE varchar(768);

UPDATE content_news_selection
SET cover_kind=CASE WHEN mode='WEB' THEN 'THEME' ELSE 'SUPPLIED' END
WHERE cover_url IS NOT NULL;

ALTER TABLE content_news_selection
    DROP CONSTRAINT ck_selection_material,
    ADD CONSTRAINT ck_selection_material CHECK (
        state NOT IN ('READY','PROCESSING','PUBLISHED') OR
        (original_at IS NOT NULL AND evidence IS NOT NULL AND category IS NOT NULL)
    ),
    ADD CONSTRAINT ck_selection_reprint CHECK (
        (NOT reprint_authorized AND original_author IS NULL) OR
        (mode='LICENSED' AND reprint_authorized AND nullif(btrim(original_author),'') IS NOT NULL
           AND char_length(title)<=60 AND granted_by IS NOT NULL)
    ),
    ADD CONSTRAINT ck_selection_image_right CHECK (
        (NOT image_authorized AND image_credit IS NULL AND cover_kind IS DISTINCT FROM 'ORIGINAL') OR
        (mode='LICENSED' AND image_authorized AND nullif(btrim(image_credit),'') IS NOT NULL
           AND cover_kind IS NOT DISTINCT FROM 'ORIGINAL' AND granted_by IS NOT NULL)
    ),
    ADD CONSTRAINT ck_selection_cover CHECK (
        (cover_url IS NULL AND cover_kind IS NULL AND state<>'PUBLISHED') OR
        (cover_url IS NOT NULL AND cover_kind IS NOT NULL AND cover_kind IN ('ORIGINAL','SUPPLIED','WANX','THEME'))
    ),
    ADD CONSTRAINT ck_selection_generated CHECK (
        (cover_kind IS DISTINCT FROM 'WANX' AND wanx_request_id IS NULL) OR
        (cover_kind IS NOT DISTINCT FROM 'WANX' AND wanx_requested_at IS NOT NULL AND wanx_request_id IS NOT NULL)
    );
CREATE INDEX idx_news_wanx_budget ON content_news_selection(wanx_requested_at) WHERE wanx_requested_at IS NOT NULL;
