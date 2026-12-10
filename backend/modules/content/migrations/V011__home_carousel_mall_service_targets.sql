ALTER TABLE content_home_slide
    DROP CONSTRAINT content_home_slide_target_check,
    ADD CONSTRAINT content_home_slide_target_check
        CHECK (target IN ('MALL', 'SERVICE', 'ACTIVITY', 'EXPERIENCE'));
