ALTER TABLE inspection_catalog_change
    DROP CONSTRAINT inspection_catalog_change_action_check,
    ADD CONSTRAINT inspection_catalog_change_action_check
        CHECK (action IN ('CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE', 'ENABLE', 'DISABLE', 'IMPORT', 'DELETE'));
