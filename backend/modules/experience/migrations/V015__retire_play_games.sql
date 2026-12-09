UPDATE experience_play_game
SET published = false
WHERE published;

UPDATE experience_play_game_draft
SET published_version = NULL
WHERE published_version IS NOT NULL;
