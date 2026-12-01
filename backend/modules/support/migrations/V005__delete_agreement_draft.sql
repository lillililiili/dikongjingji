ALTER TABLE platform_agreement
    ADD COLUMN deleted_at timestamptz,
    ADD CHECK (deleted_at IS NULL OR published_on IS NULL),
    DROP CONSTRAINT platform_agreement_doc_version_key;

CREATE UNIQUE INDEX idx_platform_agreement_active_version ON platform_agreement(doc, version)
    WHERE deleted_at IS NULL;

ALTER TABLE platform_agreement_change
    DROP CONSTRAINT platform_agreement_change_action_check,
    ADD CHECK (action IN ('CREATE','UPDATE','PUBLISH','DELETE'));
