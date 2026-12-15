-- 用户发布视频，先审后发（契约 contracts/openapi-content.yaml 1.6.0、contracts/openapi-ops-content.yaml 1.4.0）。
-- 登录用户在 App 上传 MP4、填标题提交，进 content_video_submission 等审核；平台运营在运营端看视频后通过或退回。
-- 通过时才在 content_article 生成一条已发布的视频，作者是这个用户（author_kind = USER，署名是打码后的显示名）。
-- 用户发布的视频不进运营端“发现内容”的视频列表，由审核页管理（可以下线）。

-- 1. 作者多一类 USER：没有机构，记账号。V001 里 author_kind 的 CHECK 是列约束，名字是 content_article_author_kind_check。
ALTER TABLE content_article DROP CONSTRAINT content_article_author_kind_check;
ALTER TABLE content_article
    ADD CONSTRAINT ck_content_article_author_kind CHECK (author_kind IN ('PROVIDER', 'MERCHANT', 'PLATFORM', 'USER'));

ALTER TABLE content_article ADD COLUMN author_account_id uuid REFERENCES identity_user(id) ON DELETE RESTRICT;

ALTER TABLE content_article DROP CONSTRAINT ck_content_article_author;
ALTER TABLE content_article
    ADD CONSTRAINT ck_content_article_author CHECK ((author_kind IN ('PLATFORM', 'USER')) = (author_org_id IS NULL)),
    ADD CONSTRAINT ck_content_article_user_author
        CHECK ((author_kind = 'USER') = (author_account_id IS NOT NULL) AND (author_kind <> 'USER' OR kind = 'VIDEO'));

-- 运营端“发现内容”只管运营录入的；视图里的列不变（a.* 展开时没有 author_account_id，这里明确列出）。
DROP VIEW content_ops_article;
CREATE VIEW content_ops_article AS
SELECT a.id, a.kind, a.title, a.author_kind, a.author_org_id, a.author_name, a.sponsored, a.city_code, a.cover_url,
       a.sample, a.status, a.published_at, a.created_at, a.updated_at, a.video_duration_seconds, a.video_orientation,
       a.video_url, a.video_caption, a.video_tags, a.video_rank, a.version, a.ever_published, a.deleted_at,
       (a.status IN ('DRAFT', 'OFFLINE')
        AND NOT EXISTS (SELECT 1 FROM content_topic_item i JOIN content_topic t ON t.id = i.topic_id
                        WHERE i.item_type = 'ARTICLE' AND i.item_id = a.id AND t.deleted_at IS NULL)) AS deletable
FROM content_article a
WHERE a.deleted_at IS NULL
  AND a.author_kind <> 'USER';

-- 2. 投稿：PENDING 待审核、APPROVED 已通过（video_id 是生成的视频）、REJECTED 退回（带原因）、
--    WITHDRAWN 用户自己删了、REMOVED 通过后被平台下线。视频和封面地址只收本平台素材存储里的地址（服务端校验）。
CREATE TABLE content_video_submission (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES identity_user(id) ON DELETE RESTRICT,
    idempotency_key uuid NOT NULL,
    city_code varchar(16) NOT NULL,
    title varchar(40) NOT NULL,
    caption varchar(200),
    video_url varchar(500) NOT NULL,
    cover_url varchar(500),
    duration_seconds integer NOT NULL CHECK (duration_seconds BETWEEN 3 AND 300),
    orientation varchar(16) NOT NULL CHECK (orientation IN ('PORTRAIT', 'LANDSCAPE')),
    status varchar(16) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'REMOVED')),
    reject_reason varchar(200),
    reviewer_id uuid REFERENCES identity_user(id) ON DELETE RESTRICT,
    reviewed_at timestamptz,
    video_id uuid REFERENCES content_article(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    CONSTRAINT uq_content_video_submission_key UNIQUE (account_id, idempotency_key),
    -- 退回的一定有原因；退回后被投稿人删掉（WITHDRAWN）的留着原因。
    CONSTRAINT ck_content_video_submission_reason CHECK (
        (status <> 'REJECTED' OR reject_reason IS NOT NULL)
        AND (status NOT IN ('PENDING', 'APPROVED', 'REMOVED') OR reject_reason IS NULL)),
    CONSTRAINT ck_content_video_submission_video CHECK (status NOT IN ('APPROVED', 'REMOVED') OR video_id IS NOT NULL),
    CONSTRAINT ck_content_video_submission_reviewed CHECK (status = 'PENDING' OR status = 'WITHDRAWN' OR reviewed_at IS NOT NULL)
);

CREATE INDEX idx_content_video_submission_account ON content_video_submission (account_id, created_at DESC, id DESC);
CREATE INDEX idx_content_video_submission_review ON content_video_submission (status, created_at, id);
