-- 2026-12-06 用户决定删掉“线上仿真”：课程试听只看录播，不再配套仿真项目（契约 openapi-course.yaml 1.2.0、
-- openapi-ops-course.yaml 1.3.0）。V002 加的 simulation_item_id 只存体验项目的 ID、没有外键，
-- 所以本迁移和体验模块删仿真项目的 V015 谁先跑都行。
ALTER TABLE course
    DROP CONSTRAINT IF EXISTS course_simulation_online_only,
    DROP COLUMN IF EXISTS simulation_item_id;
