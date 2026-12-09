-- 老场馆及其项目、排期、设备、预约和审计记录保留原 ID。
DROP TRIGGER venue_track_draft_history ON venue;
-- 线上体验项目仍使用 experience_track_draft_history 函数。
ALTER TABLE venue DROP COLUMN draft_only_since_creation;
UPDATE venue SET status = 'OFFLINE', version = version + 1 WHERE status = 'DRAFT';
ALTER TABLE venue ALTER COLUMN status SET DEFAULT 'OFFLINE';
ALTER TABLE venue DROP CONSTRAINT venue_status_check;
ALTER TABLE venue ADD CONSTRAINT venue_status_check CHECK (status IN ('OFFLINE', 'PUBLISHED', 'DELETED'));
CREATE INDEX idx_venue_booking_unsettled ON venue_booking (venue_id, session_id)
    WHERE status IN ('PENDING_PAYMENT', 'CONFIRMED');
