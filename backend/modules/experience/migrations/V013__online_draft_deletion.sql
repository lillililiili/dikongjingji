-- 旧的 IMPORT 只记动作，不记当时状态。只有完整、从草稿创建开始且没有发布/导入的历史能证明从未发布。
ALTER TABLE experience_item ADD COLUMN draft_only_since_creation boolean NOT NULL DEFAULT false;
UPDATE experience_item i SET draft_only_since_creation = true
WHERE i.status = 'DRAFT'
  AND EXISTS (SELECT 1 FROM experience_item_change h WHERE h.experience_id = i.id AND h.version = 0 AND h.action = 'CREATE')
  AND (SELECT count(*) FROM experience_item_change h WHERE h.experience_id = i.id) = i.version + 1
  AND NOT EXISTS (SELECT 1 FROM experience_item_change h WHERE h.experience_id = i.id AND h.action NOT IN ('CREATE', 'UPDATE'));

-- 所有写入路径（包含导入）都记录是否始终处于草稿。
CREATE TRIGGER experience_track_draft_history BEFORE INSERT OR UPDATE OF status ON experience_item
FOR EACH ROW EXECUTE FUNCTION experience_track_draft_history();

ALTER TABLE experience_item_change DROP CONSTRAINT experience_item_change_action_check;
ALTER TABLE experience_item_change ADD CONSTRAINT experience_item_change_action_check
    CHECK (action IN ('CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE', 'IMPORT', 'DELETE'));
