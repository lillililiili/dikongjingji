ALTER TABLE experience_play_game_draft
    ADD COLUMN deleted_at timestamptz,
    ADD CHECK (deleted_at IS NULL OR published_version IS NULL);

ALTER TABLE experience_play_game_change
    DROP CONSTRAINT experience_play_game_change_action_check,
    ADD CHECK (action IN ('CREATE','EDIT','PUBLISH','OFFLINE','DELETE'));
