-- V004 以前没有首次发布时间，模板也允许把现有活动改为草稿。只给可证明始终为草稿的旧活动开放删除。
ALTER TABLE activity ADD COLUMN draft_only_since_creation boolean NOT NULL DEFAULT false;

UPDATE activity a SET draft_only_since_creation = true
WHERE a.status = 'DRAFT' AND a.first_published_at IS NULL
  AND EXISTS (
      SELECT 1 FROM activity_ops_change c
      WHERE c.activity_id = a.id AND c.subject_type = 'ACTIVITY' AND c.changed_at = a.created_at
        AND (c.action = 'CREATE' OR (c.action = 'IMPORT' AND c.summary LIKE '%）新建活动“%')))
  AND NOT EXISTS (
      SELECT 1 FROM activity_ops_change c
      WHERE c.activity_id = a.id AND c.subject_type = 'ACTIVITY'
        AND (c.action IN ('PUBLISH', 'OFFLINE', 'DELETE')
             OR (c.action = 'IMPORT' AND (char_length(c.summary) >= 200 OR c.summary NOT LIKE '%，状态 DRAFT'))));

-- 同一行的所有状态写入（含导入覆盖）共用这条规则。状态回到草稿不重置历史。
CREATE FUNCTION activity_track_draft_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.draft_only_since_creation := NEW.status = 'DRAFT' AND NEW.first_published_at IS NULL;
    ELSE
        NEW.draft_only_since_creation := OLD.draft_only_since_creation AND NEW.status = 'DRAFT'
                                         AND NEW.first_published_at IS NULL;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER activity_track_draft_history BEFORE INSERT OR UPDATE OF status, first_published_at ON activity
FOR EACH ROW EXECUTE FUNCTION activity_track_draft_history();
