ALTER TABLE course
    DROP CONSTRAINT course_only_unused_drafts_deleted,
    ADD CONSTRAINT course_only_unlisted_or_draft_deleted CHECK (
        deleted_at IS NULL OR (status IN ('DRAFT', 'UNLISTED') AND experience_item_id IS NULL)
    );
