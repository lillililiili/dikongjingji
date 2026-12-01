ALTER TABLE platform_map_place
    ADD COLUMN deleted_at timestamptz,
    ADD CONSTRAINT platform_map_place_deleted_inactive CHECK (deleted_at IS NULL OR NOT published);

-- 删除事件的修改前快照保留，修改后没有可用地点。
ALTER TABLE platform_map_place_change
    ALTER COLUMN current_value DROP NOT NULL,
    ADD CONSTRAINT platform_map_place_change_has_snapshot CHECK (previous_value IS NOT NULL OR current_value IS NOT NULL);
