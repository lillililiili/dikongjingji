-- 2026-12-11：支持已停用且名下无未删除子类目与巡检服务的巡检类目软删除（保留历史编码与审计记录）。
ALTER TABLE inspection_category DROP CONSTRAINT IF EXISTS inspection_category_status_check;
ALTER TABLE inspection_category ADD CONSTRAINT inspection_category_status_check
    CHECK (status IN ('ACTIVE', 'INACTIVE', 'DELETED'));
