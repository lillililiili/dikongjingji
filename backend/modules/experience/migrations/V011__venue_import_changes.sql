-- 批量导入 VENUES 类（docs/ops/首批资源导入.md §3 第 5 节）写入体验模块：每个导入的场馆在 venue_ops_change、每个导入的
-- 线上体验项目在 experience_item_change 记一条 IMPORT。只放宽两张记录表的动作约束，不改已有数据。
-- 两条约束都是建表时的列级 CHECK，名字由 PostgreSQL 生成：<表名>_action_check。

ALTER TABLE venue_ops_change DROP CONSTRAINT venue_ops_change_action_check;
ALTER TABLE venue_ops_change ADD CONSTRAINT venue_ops_change_action_check
    CHECK (action IN ('CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE', 'ENABLE', 'DISABLE', 'GENERATE',
                      'STOP_SALE', 'RESUME_SALE', 'CANCEL', 'IMPORT'));

ALTER TABLE experience_item_change DROP CONSTRAINT experience_item_change_action_check;
ALTER TABLE experience_item_change ADD CONSTRAINT experience_item_change_action_check
    CHECK (action IN ('CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE', 'IMPORT'));
