-- 计时软件项目下架。旧记录、项目关联、体验快照继续供本人和运营查询。
UPDATE experience_item
SET status = 'OFFLINE', version = version + 1, updated_at = now()
WHERE type = 'SOFTWARE_TRIAL' AND status = 'PUBLISHED';

ALTER TABLE experience_item
    ADD CONSTRAINT ck_experience_no_published_timer_only_software
    CHECK (type <> 'SOFTWARE_TRIAL' OR status <> 'PUBLISHED');
