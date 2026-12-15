ALTER TABLE platform_agreement
    DROP CONSTRAINT platform_agreement_check,
    ADD COLUMN activated_at timestamptz,
    ADD CONSTRAINT ck_agreement_activation_published CHECK (activated_at IS NULL OR published_on IS NOT NULL);

-- 草稿删除后可以复用版本号。保留已发布的版本号，以便按原版本追溯用户同意记录。
DROP INDEX idx_platform_agreement_active_version;
CREATE UNIQUE INDEX idx_platform_agreement_active_version ON platform_agreement(doc, version)
    WHERE deleted_at IS NULL OR published_on IS NOT NULL;

ALTER TABLE platform_agreement_change
    DROP CONSTRAINT platform_agreement_change_action_check,
    ADD CONSTRAINT platform_agreement_change_action_check
        CHECK (action IN ('CREATE','UPDATE','PUBLISH','REACTIVATE','DELETE'));

-- 旧记录和按日排期的版本在北京时间零点生效，手动启用精确到操作时刻。
CREATE VIEW platform_current_agreement AS
SELECT DISTINCT ON (doc) doc, id, title, version, (effective_at AT TIME ZONE 'Asia/Shanghai')::date AS effective_on
FROM (
    SELECT a.doc, a.id, a.title, a.version,
           coalesce(a.activated_at, a.published_on::timestamp AT TIME ZONE 'Asia/Shanghai') AS effective_at
    FROM platform_agreement a
    WHERE a.deleted_at IS NULL
      AND a.published_on <= (statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date
      AND EXISTS (SELECT 1 FROM platform_agreement_section s WHERE s.agreement_id = a.id)
) eligible
ORDER BY doc, effective_at DESC, id;
