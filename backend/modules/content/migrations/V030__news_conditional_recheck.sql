-- 既有 WEB 任务仍走二次联网。授权供稿沿用原许可和审核流程，不读取该开关。
ALTER TABLE content_news_selection
    ADD COLUMN recheck_required boolean NOT NULL DEFAULT true,
    DROP CONSTRAINT ck_selection_origin,
    ADD CONSTRAINT ck_selection_origin CHECK (
      (mode='LICENSED' AND source_id IS NOT NULL AND web_actor IS NULL AND secondary_url IS NULL
         AND (state NOT IN ('READY','PROCESSING','PUBLISHED') OR (granted_by IS NOT NULL AND granted_at IS NOT NULL)))
      OR
      (mode='WEB' AND source_id IS NULL AND granted_by IS NULL AND granted_at IS NULL AND web_actor IS NOT NULL
         AND primary_title IS NOT NULL AND research_id IS NOT NULL
         AND ((secondary_url IS NULL AND secondary_title IS NULL)
              OR (secondary_url IS NOT NULL AND secondary_title IS NOT NULL AND url<>secondary_url))
         AND ((recheck_required AND (state<>'PUBLISHED' OR recheck_id IS NOT NULL))
              OR (NOT recheck_required AND recheck_id IS NULL)))
    ),
    -- 新发布稿的回执必须彼此独立。历史已发稿保留原记录，撤下不受影响。
    ADD CONSTRAINT ck_selection_web_receipts CHECK (
        mode<>'WEB' OR state<>'PUBLISHED' OR
        (nullif(btrim(verification_id),'') IS NOT NULL AND verification_id<>research_id
         AND nullif(btrim(moderation_id),'') IS NOT NULL
         AND (NOT recheck_required OR
              (nullif(btrim(recheck_id),'') IS NOT NULL AND recheck_id NOT IN (research_id,verification_id))))
    ) NOT VALID;
