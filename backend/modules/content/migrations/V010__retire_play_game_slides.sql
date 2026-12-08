DELETE FROM content_home_slide_change AS change
USING content_home_slide AS slide
WHERE change.city_code = slide.city_code
  AND change.slide_id = slide.id
  AND slide.target = 'PLAY_GAMES';

DELETE FROM content_home_slide
WHERE target = 'PLAY_GAMES';

ALTER TABLE content_home_slide
    DROP CONSTRAINT content_home_slide_target_check,
    ADD CONSTRAINT content_home_slide_target_check CHECK (target IN ('ACTIVITY', 'EXPERIENCE'));
