ALTER TABLE content_article ADD COLUMN deleted_at timestamptz,
    ADD COLUMN ever_published boolean NOT NULL DEFAULT false;
ALTER TABLE content_topic ADD COLUMN deleted_at timestamptz,
    ADD COLUMN ever_published boolean NOT NULL DEFAULT false;

-- 历史导入允许把已上线内容改回草稿。若首次导入只是覆盖旧数据且没有创建记录，
-- 无法证明它从未上线，和已上线的对象一起保留。图文与视频共用主表，导入可改类型。
CREATE TEMP TABLE content_protected_history ON COMMIT DROP AS
SELECT subject_id, (subject_type = 'TOPIC') AS is_topic
FROM content_ops_change
GROUP BY subject_id, (subject_type = 'TOPIC')
HAVING bool_or(action IN ('PUBLISH', 'OFFLINE') OR (action = 'IMPORT' AND summary NOT LIKE '%，状态 DRAFT'))
    OR (bool_or(action = 'IMPORT')
        AND NOT bool_or(action = 'CREATE' OR (action = 'IMPORT' AND summary LIKE '%）新建%')));

UPDATE content_article SET ever_published = true
WHERE status <> 'DRAFT' OR published_at IS NOT NULL
    OR id IN (SELECT subject_id FROM content_protected_history WHERE NOT is_topic);
UPDATE content_topic SET ever_published = true
WHERE status <> 'DRAFT' OR id IN (SELECT subject_id FROM content_protected_history WHERE is_topic);

CREATE FUNCTION content_remember_publication() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.ever_published := NEW.status <> 'DRAFT' OR NEW.ever_published;
    IF TG_OP = 'UPDATE' THEN
        NEW.ever_published := NEW.ever_published OR OLD.ever_published OR OLD.status <> 'DRAFT';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER content_article_publication BEFORE INSERT OR UPDATE OF status ON content_article
    FOR EACH ROW EXECUTE FUNCTION content_remember_publication();
CREATE TRIGGER content_topic_publication BEFORE INSERT OR UPDATE OF status ON content_topic
    FOR EACH ROW EXECUTE FUNCTION content_remember_publication();

ALTER TABLE content_ops_change DROP CONSTRAINT ck_content_ops_change_action;
ALTER TABLE content_ops_change ADD CONSTRAINT ck_content_ops_change_action
    CHECK (action IN ('CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE', 'IMPORT', 'DELETE'));

CREATE INDEX idx_content_topic_article_target ON content_topic_item(item_id)
    WHERE item_type = 'ARTICLE';

-- 运营列表和写入校验共用同一可删除条件。软删除的专题不再占用其图文。
CREATE VIEW content_ops_article AS
SELECT a.*, (a.status = 'DRAFT' AND NOT a.ever_published AND a.published_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM content_topic_item i JOIN content_topic t ON t.id = i.topic_id
                    WHERE i.item_type = 'ARTICLE' AND i.item_id = a.id AND t.deleted_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM content_video_like l WHERE l.video_id = a.id)
    AND NOT EXISTS (SELECT 1 FROM content_video_comment c WHERE c.video_id = a.id)) AS deletable
FROM content_article a WHERE a.deleted_at IS NULL;

CREATE VIEW content_ops_topic AS
SELECT t.*, (t.status = 'DRAFT' AND NOT t.ever_published) AS deletable
FROM content_topic t WHERE t.deleted_at IS NULL;
