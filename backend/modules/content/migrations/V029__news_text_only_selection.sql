-- 仅自动选稿可缺图。普通图文和投稿的发布条件不变，保留历史素材和审核记录。
ALTER TABLE content_news_selection
    DROP CONSTRAINT ck_selection_cover,
    ADD CONSTRAINT ck_selection_cover CHECK (
        (cover_url IS NULL AND cover_kind IS NULL AND NOT image_authorized
            AND (state <> 'PUBLISHED' OR
                 (nullif(btrim(verification_id),'') IS NOT NULL AND nullif(btrim(moderation_id),'') IS NOT NULL)))
        OR (cover_url IS NOT NULL AND cover_kind IS NOT NULL
            AND (cover_kind IN ('ORIGINAL','SUPPLIED','THEME') OR wanx_request_id IS NOT NULL))
    );
