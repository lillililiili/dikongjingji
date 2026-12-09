-- 2026-12-08 用户要求把线上仿真留下的列彻底删掉。V006 已经把 simulation_item_id 全部清空并用 CHECK 压成空值，
-- 代码已经不读不写这一列；这里删列（ck_course_simulation_item_retired 随列删除）。
-- 这一列只存体验项目的 ID、没有外键，和体验模块的 V017 谁先跑都行。
ALTER TABLE course
    DROP COLUMN simulation_item_id;
