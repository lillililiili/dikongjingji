-- 只保存用户主动设置的公开资料，独立于登录名、实名资料、机构名称和历史打码署名。
CREATE TABLE content_user_profile (
    account_id uuid PRIMARY KEY,
    nickname varchar(20),
    bio varchar(100),
    avatar_url text,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
