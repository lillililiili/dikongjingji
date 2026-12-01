ALTER TABLE course
    ADD COLUMN deleted_at timestamptz,
    ADD CONSTRAINT course_only_unused_drafts_deleted CHECK (
        deleted_at IS NULL OR (status = 'DRAFT' AND first_listed_at IS NULL AND experience_item_id IS NULL)
    );

ALTER TABLE course_ops_change
    DROP CONSTRAINT course_ops_change_action_check,
    ADD CONSTRAINT course_ops_change_action_check CHECK (action IN ('CREATE', 'UPDATE', 'OUTLINE', 'LIST', 'UNLIST', 'DELETE'));
