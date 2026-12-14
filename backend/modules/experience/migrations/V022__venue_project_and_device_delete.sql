-- 2026-12-11：支持已停用场馆可预约项目与馆内展示设备的软删除（保留历史预约与核销记录关联）。
ALTER TABLE venue_project DROP CONSTRAINT IF EXISTS venue_project_status_check;
ALTER TABLE venue_project ADD CONSTRAINT venue_project_status_check
    CHECK (status IN ('ACTIVE', 'DISABLED', 'DELETED'));

ALTER TABLE venue_device DROP CONSTRAINT IF EXISTS venue_device_status_check;
ALTER TABLE venue_device ADD CONSTRAINT venue_device_status_check
    CHECK (status IN ('ACTIVE', 'DISABLED', 'DELETED'));
