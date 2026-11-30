-- 批量导入 SERVICES 类写入专业服务（2026-11-30，运营端“批量导入”模板 06g–06i，docs/ops/首批资源导入.md §3 第 6 节）。
-- 导入按 ID upsert 服务，每个服务记一条动作为 IMPORT 的改动记录；改动记录的动作约束多一种，不改已有数据。

ALTER TABLE pro_service_change DROP CONSTRAINT pro_service_change_action_check;
ALTER TABLE pro_service_change ADD CONSTRAINT pro_service_change_action_check
    CHECK (action IN ('CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE', 'IMPORT'));
