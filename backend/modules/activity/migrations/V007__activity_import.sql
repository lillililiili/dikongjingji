-- 批量导入 ACTIVITIES 类写入活动与场次（2026-11-30，docs/ops/首批资源导入.md §4；契约 contracts/openapi-ops-import.yaml）。
-- 导入直接按 ID upsert，每个活动在 activity_ops_change 里记一条 IMPORT；只放宽动作约束，不改已有数据。

ALTER TABLE activity_ops_change DROP CONSTRAINT activity_ops_change_action_check;
ALTER TABLE activity_ops_change ADD CONSTRAINT activity_ops_change_action_check CHECK (action IN (
    'CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE', 'DELETE', 'STOP_SALE', 'RESUME_SALE', 'IMPORT'));
