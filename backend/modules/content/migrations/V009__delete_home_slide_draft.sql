ALTER TABLE content_home_slide
    DROP CONSTRAINT content_home_slide_status_check,
    ADD CHECK (status IN ('DRAFT','PUBLISHED','OFFLINE','DELETED'));
