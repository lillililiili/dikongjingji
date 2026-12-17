-- 知识推荐只使用真实互动。不从详情访问、视频或旧数据补填。
CREATE TABLE content_knowledge_read (
    article_id uuid NOT NULL REFERENCES content_article(id) ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES identity_user(id) ON DELETE CASCADE,
    last_read_at timestamptz NOT NULL,
    PRIMARY KEY (article_id, account_id)
);
CREATE INDEX idx_knowledge_recent_read ON content_knowledge_read (last_read_at, article_id);

CREATE TABLE content_knowledge_like (
    article_id uuid NOT NULL REFERENCES content_article(id) ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES identity_user(id) ON DELETE CASCADE,
    liked_at timestamptz NOT NULL,
    PRIMARY KEY (article_id, account_id)
);
CREATE INDEX idx_knowledge_recent_like ON content_knowledge_like (liked_at, article_id);
