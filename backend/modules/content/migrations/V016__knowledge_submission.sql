-- 不改视频投稿和运营视图。用户发布的知识也必须指定城市。
ALTER TABLE content_article DROP CONSTRAINT ck_content_article_user_author;
ALTER TABLE content_article ADD CONSTRAINT ck_content_article_user_author CHECK (
    (author_kind = 'USER') = (author_account_id IS NOT NULL)
    AND (author_kind <> 'USER' OR (kind IN ('VIDEO','KNOWLEDGE') AND city_code IS NOT NULL))
);

CREATE TABLE content_knowledge_submission (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES identity_user(id) ON DELETE RESTRICT,
    idempotency_key uuid NOT NULL,
    city_code varchar(16) NOT NULL,
    title varchar(60) NOT NULL,
    cover_url varchar(500) NOT NULL,
    body varchar(3000) NOT NULL,
    image_urls varchar(500)[] NOT NULL CHECK (cardinality(image_urls) <= 9),
    status varchar(16) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','APPROVED','REJECTED','REMOVED','WITHDRAWN')),
    reject_reason varchar(200),
    reviewer_id uuid REFERENCES identity_user(id) ON DELETE RESTRICT,
    reviewed_at timestamptz,
    article_id uuid UNIQUE REFERENCES content_article(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL,
    removed_by uuid REFERENCES identity_user(id) ON DELETE RESTRICT,
    removed_at timestamptz,
    withdrawn_at timestamptz,
    UNIQUE (account_id, idempotency_key),
    CHECK (status <> 'REJECTED' OR reject_reason IS NOT NULL),
    CHECK (status IN ('PENDING','WITHDRAWN') OR (reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL)),
    CHECK (status NOT IN ('APPROVED','REMOVED') OR article_id IS NOT NULL),
    CHECK (status <> 'REMOVED' OR (removed_by IS NOT NULL AND removed_at IS NOT NULL)),
    CHECK ((status = 'WITHDRAWN') = (withdrawn_at IS NOT NULL))
);
CREATE INDEX idx_content_knowledge_mine ON content_knowledge_submission (account_id, created_at DESC, id DESC);
CREATE INDEX idx_content_knowledge_review ON content_knowledge_submission (status, created_at, id);
