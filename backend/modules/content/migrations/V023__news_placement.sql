-- 保留旧稿及其频道、链接。未分类稿件进入“全部”，没有截止时间则沿用已有上下线规则。
ALTER TABLE content_article
    ADD COLUMN news_category varchar(16),
    ADD COLUMN news_source varchar(60),
    ADD COLUMN news_headline boolean NOT NULL DEFAULT false,
    ADD COLUMN news_expires_at timestamptz,
    ADD CONSTRAINT ck_content_news_category CHECK (
        news_category IN ('INDUSTRY', 'NEW_PRODUCT', 'POLICY', 'REVIEW', 'TECHNOLOGY')),
    ADD CONSTRAINT ck_content_news_headline CHECK (NOT news_headline OR NOT sponsored);

CREATE INDEX idx_content_news_category ON content_article (news_category, published_at DESC, id DESC)
    WHERE status = 'PUBLISHED' AND deleted_at IS NULL AND kind IN ('KNOWLEDGE','CASE');
