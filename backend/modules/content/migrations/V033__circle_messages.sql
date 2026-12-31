-- 圈内通知与已有的账号提醒分开，互动不保存发送方的手机号或工作资料。
CREATE TABLE circle_notice (
    id uuid PRIMARY KEY,
    recipient_id uuid NOT NULL REFERENCES circle_profile,
    actor_id uuid REFERENCES circle_profile,
    kind text NOT NULL CHECK(kind IN ('LIKE','FOLLOW','COMMENT','REPLY','APPROVE','REJECT','HIDE','BAN','RESOLVE')),
    body varchar(500) NOT NULL,
    post_id uuid REFERENCES circle_post,
    read_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (actor_id IS NULL OR actor_id<>recipient_id)
);
CREATE INDEX circle_inbox ON circle_notice(recipient_id,created_at DESC,id);
CREATE INDEX circle_unread ON circle_notice(recipient_id) WHERE read_at IS NULL;
CREATE INDEX circle_notice_source ON circle_notice(actor_id,recipient_id,kind,post_id);
