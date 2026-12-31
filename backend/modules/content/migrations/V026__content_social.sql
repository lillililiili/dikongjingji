-- 作品互动使用独立的公开身份。存量文章保留原账号关联，不把登录账号 UUID 作为公开作者标识。
CREATE TABLE content_social_author (
    account_id uuid PRIMARY KEY REFERENCES identity_user(id),
    public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE
);
INSERT INTO content_social_author(account_id)
SELECT DISTINCT author_account_id FROM content_article WHERE author_kind='USER';

CREATE FUNCTION content_social_new_author() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO content_social_author(account_id) VALUES(NEW.author_account_id) ON CONFLICT DO NOTHING;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_content_social_author AFTER INSERT OR UPDATE OF author_account_id ON content_article
    FOR EACH ROW WHEN (NEW.author_account_id IS NOT NULL) EXECUTE FUNCTION content_social_new_author();

CREATE TABLE content_social_follow (
    account_id uuid NOT NULL REFERENCES identity_user(id),
    owner_id uuid NOT NULL REFERENCES content_social_author(account_id),
    article_id uuid NOT NULL REFERENCES content_article(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (account_id, owner_id),
    CHECK(account_id <> owner_id)
);
CREATE INDEX idx_social_fans ON content_social_follow(owner_id);
CREATE TABLE content_social_hide (
    account_id uuid NOT NULL REFERENCES identity_user(id),
    article_id uuid NOT NULL REFERENCES content_article(id) ON DELETE CASCADE,
    PRIMARY KEY (account_id,article_id)
);
CREATE TABLE content_social_thread (
    article_id uuid PRIMARY KEY REFERENCES content_article(id) ON DELETE CASCADE,
    enabled boolean NOT NULL,
    version integer NOT NULL
);
CREATE TABLE content_social_comment (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    article_id uuid NOT NULL REFERENCES content_article(id) ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES identity_user(id),
    parent_id uuid,
    body varchar(300) NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 300),
    by_author boolean NOT NULL,
    hidden boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 0,
    client_key uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(account_id,client_key),
    UNIQUE(article_id,id),
    FOREIGN KEY(article_id,parent_id) REFERENCES content_social_comment(article_id,id),
    CHECK(parent_id IS DISTINCT FROM id)
);
CREATE INDEX idx_social_comment_recent ON content_social_comment(article_id,created_at DESC,id DESC);
CREATE INDEX idx_social_comment_by_user ON content_social_comment(account_id,created_at DESC);
CREATE INDEX idx_social_reply ON content_social_comment(parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX idx_social_hidden_comment ON content_social_comment(id) WHERE hidden;
CREATE TABLE content_social_like (
    comment_id uuid NOT NULL REFERENCES content_social_comment(id) ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES identity_user(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(comment_id,account_id)
);
CREATE TABLE content_social_report (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    article_id uuid NOT NULL REFERENCES content_article(id) ON DELETE CASCADE,
    comment_id uuid,
    account_id uuid NOT NULL REFERENCES identity_user(id),
    reason varchar(16) NOT NULL CHECK(reason IN ('AD_SPAM','ABUSE','ILLEGAL','OTHER')),
    created_at timestamptz NOT NULL DEFAULT now(),
    closed boolean NOT NULL DEFAULT false,
    FOREIGN KEY(article_id,comment_id) REFERENCES content_social_comment(article_id,id)
);
CREATE UNIQUE INDEX uq_social_report_work ON content_social_report(account_id,article_id) WHERE comment_id IS NULL;
CREATE UNIQUE INDEX uq_social_report_comment ON content_social_report(account_id,comment_id) WHERE comment_id IS NOT NULL;
CREATE INDEX idx_social_report_queue ON content_social_report(closed,created_at DESC,id DESC);

CREATE TABLE content_social_audit (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    operator_id uuid NOT NULL REFERENCES identity_user(id),
    target varchar(40) NOT NULL,
    article_id uuid NOT NULL,
    action varchar(20) NOT NULL CHECK(action IN ('hide','restore','close','disable-comments','enable-comments')),
    previous_version integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 多级回复在上游评论被隐藏后一起停止展示。恢复时仍保留每条评论自己的治理状态。
CREATE VIEW content_social_visible_comment AS
WITH RECURSIVE suppressed(id) AS (
    SELECT id FROM content_social_comment WHERE hidden
    UNION
    SELECT c.id FROM content_social_comment c JOIN suppressed s ON s.id=c.parent_id
)
SELECT c.* FROM content_social_comment c
WHERE NOT EXISTS (SELECT 1 FROM suppressed s WHERE s.id=c.id)
  AND NOT EXISTS (SELECT 1 FROM content_social_thread t WHERE t.article_id=c.article_id AND NOT t.enabled);

-- 只保存读回执。通知每次从有效事件派生，不保留撤回的作品标题或已隐藏评论的正文。
CREATE TABLE content_social_read (
    account_id uuid NOT NULL REFERENCES identity_user(id),
    notice_id uuid NOT NULL,
    read_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(account_id,notice_id)
);

CREATE VIEW content_social_events AS
SELECT c.id AS source_id,c.article_id,c.account_id AS actor_id,
       coalesce(parent.account_id,a.author_account_id) AS recipient_id,
       CASE WHEN c.parent_id IS NULL THEN '评论了你的作品' ELSE '回复了你的评论' END AS label,
       CASE WHEN c.parent_id IS NULL THEN 'comment' ELSE 'reply' END AS event_type,c.created_at
FROM content_social_visible_comment c JOIN content_article a ON a.id=c.article_id
LEFT JOIN content_social_comment parent ON parent.id=c.parent_id
UNION ALL
SELECT c.id,c.article_id,l.account_id,c.account_id,'赞了你的评论','reaction',l.created_at
FROM content_social_like l JOIN content_social_visible_comment c ON c.id=l.comment_id
UNION ALL
SELECT f.owner_id,f.article_id,f.account_id,f.owner_id,'关注了你','follow',f.created_at FROM content_social_follow f
UNION ALL
SELECT a.id,a.id,l.account_id,a.author_account_id,'赞了你的作品','article-like',l.liked_at
FROM content_knowledge_like l JOIN content_article a ON a.id=l.article_id
UNION ALL
SELECT a.id,a.id,l.account_id,a.author_account_id,'赞了你的作品','video-like',l.created_at
FROM content_video_like l JOIN content_article a ON a.id=l.video_id
UNION ALL
SELECT c.id,a.id,c.account_id,a.author_account_id,'评论了你的作品','video-comment',c.created_at
FROM content_video_comment c JOIN content_article a ON a.id=c.video_id WHERE c.status='VISIBLE';
