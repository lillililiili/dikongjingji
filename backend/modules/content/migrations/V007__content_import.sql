-- 批量导入 CONTENT 类（2026-11-30，docs/ops/首批资源导入.md §3 第 7 节）：图文、视频和专题由内容模块的导入服务按 ID upsert，
-- 每篇、每个专题在改动记录里记一条 IMPORT。只放宽改动记录动作的约束，不改已有数据。
-- V004 里 action 的 CHECK 是列约束，PostgreSQL 给它的名字是 content_ops_change_action_check。

ALTER TABLE content_ops_change DROP CONSTRAINT content_ops_change_action_check;
ALTER TABLE content_ops_change
    ADD CONSTRAINT ck_content_ops_change_action
        CHECK (action IN ('CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE', 'IMPORT'));
