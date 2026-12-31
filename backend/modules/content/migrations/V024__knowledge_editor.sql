-- 旧稿来源、AI 声明留空，不能推定为原创。仅允许用户资讯使用全国范围，视频仍需城市。
ALTER TABLE content_article DROP CONSTRAINT ck_content_article_user_author;
ALTER TABLE content_article ADD CONSTRAINT ck_content_article_user_author CHECK (
    (author_kind = 'USER') = (author_account_id IS NOT NULL)
    AND (author_kind <> 'USER' OR kind = 'KNOWLEDGE' OR (kind = 'VIDEO' AND city_code IS NOT NULL))
);

-- 授权凭证仅供平台审核。不进入公开媒体、内容检索或第三方审核服务。
CREATE TABLE content_knowledge_proof (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES identity_user(id),
    jpeg bytea NOT NULL CHECK (octet_length(jpeg) BETWEEN 1 AND 2097152),
    created_at timestamptz NOT NULL,
    UNIQUE(id, account_id)
);
CREATE INDEX idx_knowledge_proof_owner ON content_knowledge_proof(account_id, created_at);

ALTER TABLE content_knowledge_submission
    ADD COLUMN category varchar(16) CHECK (category IN ('INDUSTRY','NEW_PRODUCT','POLICY','REVIEW','TECHNOLOGY')),
    ADD COLUMN source varchar(12) CHECK (source IN ('ORIGINAL','LICENSED')),
    ADD COLUMN original_author varchar(40),
    ADD COLUMN source_url varchar(420),
    ADD COLUMN proof_id uuid,
    ADD COLUMN ai_generated boolean,
    ADD COLUMN revision_of uuid REFERENCES content_knowledge_submission(id),
    ADD COLUMN rights_confirmed_at timestamptz,
    ADD COLUMN rights_checked_at timestamptz,
    ADD FOREIGN KEY (proof_id, account_id) REFERENCES content_knowledge_proof(id, account_id),
    ADD CHECK (source IS NULL OR (category IS NOT NULL AND ai_generated IS NOT NULL
        AND rights_confirmed_at IS NOT NULL AND (status <> 'APPROVED' OR rights_checked_at IS NOT NULL))),
    ADD CHECK (source <> 'LICENSED' OR (original_author IS NOT NULL AND source_url IS NOT NULL AND proof_id IS NOT NULL));
CREATE INDEX idx_knowledge_proof_submitted ON content_knowledge_submission(proof_id) WHERE proof_id IS NOT NULL;

-- 草稿号随作者保存，提交时兼作幂等键。未提交的草稿不进审核队列。
CREATE TABLE content_knowledge_draft (
    account_id uuid NOT NULL REFERENCES identity_user(id),
    id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    updated_at timestamptz NOT NULL,
    city_code varchar(16),
    title varchar(60),
    cover_url varchar(500),
    body varchar(3000),
    image_urls varchar(500)[] NOT NULL CHECK (cardinality(image_urls) <= 9),
    category varchar(16),
    source varchar(12) NOT NULL CHECK (source IN ('ORIGINAL','LICENSED')),
    original_author varchar(40),
    source_url varchar(420),
    proof_id uuid,
    ai_generated boolean,
    revision_of uuid REFERENCES content_knowledge_submission(id),
    PRIMARY KEY(account_id,id),
    FOREIGN KEY (proof_id, account_id) REFERENCES content_knowledge_proof(id, account_id)
);
CREATE INDEX idx_knowledge_proof_draft ON content_knowledge_draft(proof_id) WHERE proof_id IS NOT NULL;
