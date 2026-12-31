-- 权限来自服务端核权名单。发现线索与可发表原件分离，历史文章不回填。
CREATE TABLE content_news_source (
    id uuid PRIMARY KEY,
    name varchar(40) NOT NULL,
    domain varchar(180) NOT NULL,
    license_ref varchar(100) NOT NULL,
    expires_at timestamptz NOT NULL,
    registered_by uuid NOT NULL REFERENCES identity_user(id),
    registered_at timestamptz NOT NULL,
    revoked_at timestamptz,
    revoked_by uuid REFERENCES identity_user(id),
    CHECK (expires_at > registered_at)
);
CREATE UNIQUE INDEX uq_news_domain ON content_news_source(domain) WHERE revoked_at IS NULL;

CREATE TABLE content_news_selection (
    id uuid PRIMARY KEY,
    source_id uuid NOT NULL REFERENCES content_news_source(id),
    topic varchar(16) NOT NULL CHECK (topic IN ('LOW_ALTITUDE','DRONE','ROBOT')),
    url varchar(400) NOT NULL,
    title varchar(120) NOT NULL,
    title_key varchar(360) NOT NULL,
    created_at timestamptz NOT NULL,
    state varchar(16) NOT NULL CHECK (state IN ('FOUND','READY','PROCESSING','BLOCKED','PUBLISHED','WITHDRAWN')),
    original_at timestamptz,
    evidence text,
    cover_url varchar(500),
    category varchar(16) CHECK (category IN ('TECHNOLOGY','NEW_PRODUCT')),
    granted_by uuid REFERENCES identity_user(id),
    granted_at timestamptz,
    claim uuid,
    claimed_at timestamptz,
    reason varchar(100),
    summary varchar(300),
    generated_title varchar(60),
    verification_id varchar(180),
    moderation_id varchar(180),
    model varchar(80),
    article_id uuid UNIQUE REFERENCES content_article(id) ON DELETE RESTRICT,
    published_at timestamptz,
    withdrawn_by uuid REFERENCES identity_user(id),
    withdrawn_at timestamptz,
    UNIQUE (url),
    UNIQUE (title_key),
    CHECK (state NOT IN ('READY','PROCESSING','PUBLISHED') OR
        (original_at IS NOT NULL AND evidence IS NOT NULL AND cover_url IS NOT NULL
         AND category IS NOT NULL AND granted_by IS NOT NULL AND granted_at IS NOT NULL)),
    CHECK (state <> 'PUBLISHED' OR (article_id IS NOT NULL AND published_at IS NOT NULL
        AND verification_id IS NOT NULL AND moderation_id IS NOT NULL))
);
CREATE INDEX idx_selection_work ON content_news_selection(state,created_at,id);
CREATE INDEX idx_selection_source ON content_news_selection(source_id);
CREATE INDEX idx_selection_count ON content_news_selection(published_at) WHERE published_at IS NOT NULL;

-- 一轮十次，按行认领并统计。多实例在同一时间槽只能创建一轮。
CREATE TABLE content_news_query (
    slot timestamptz NOT NULL,
    ordinal integer NOT NULL,
    topic varchar(16) NOT NULL,
    query text NOT NULL,
    requested_by uuid REFERENCES identity_user(id),
    started_at timestamptz,
    completed_at timestamptz,
    success boolean,
    PRIMARY KEY(slot,ordinal)
);
