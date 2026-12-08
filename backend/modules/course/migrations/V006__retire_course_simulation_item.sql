UPDATE course SET simulation_item_id = NULL WHERE simulation_item_id IS NOT NULL;

ALTER TABLE course
    DROP CONSTRAINT course_simulation_online_only,
    ADD CONSTRAINT ck_course_simulation_item_retired CHECK (simulation_item_id IS NULL);
