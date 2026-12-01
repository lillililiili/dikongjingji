-- 有些旧场馆没有首次上线时间，历史导入也可能将其改回草稿。只能证明从新建起一直是草稿的才开放删除。
ALTER TABLE venue ADD COLUMN draft_only_since_creation boolean NOT NULL DEFAULT false;
UPDATE venue v SET draft_only_since_creation = true
WHERE v.status = 'DRAFT' AND v.published_at IS NULL AND v.ops_create_key IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM venue_ops_change h WHERE h.venue_id = v.id AND h.subject_type = 'VENUE'
                  AND h.action IN ('PUBLISH', 'OFFLINE', 'IMPORT'));

CREATE FUNCTION experience_track_draft_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.draft_only_since_creation := NEW.status = 'DRAFT';
    ELSE
        NEW.draft_only_since_creation := OLD.draft_only_since_creation AND NEW.status = 'DRAFT';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER venue_track_draft_history BEFORE INSERT OR UPDATE OF status ON venue
FOR EACH ROW EXECUTE FUNCTION experience_track_draft_history();

-- 草稿保留主记录并标记 DELETED。只追加改动记录。
ALTER TABLE venue_ops_change DROP CONSTRAINT venue_ops_change_action_check;
ALTER TABLE venue_ops_change ADD CONSTRAINT venue_ops_change_action_check
    CHECK (action IN ('CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE', 'ENABLE', 'DISABLE', 'GENERATE',
                      'STOP_SALE', 'RESUME_SALE', 'CANCEL', 'IMPORT', 'DELETE'));
