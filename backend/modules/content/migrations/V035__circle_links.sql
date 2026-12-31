-- 关联仅限圈内。关系标识可供双方解绑，grant_id 只用于当前已授权的工作会话。
CREATE TABLE circle_link (
    id uuid PRIMARY KEY,
    pilot_id uuid NOT NULL UNIQUE,
    customer_id uuid NOT NULL UNIQUE,
    grant_id uuid NOT NULL UNIQUE,
    pilot_sid uuid NOT NULL,
    pilot_version integer NOT NULL,
    pilot_organization_id uuid NOT NULL,
    customer_sid uuid NOT NULL,
    customer_version integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    authorized_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (pilot_id <> customer_id)
);

-- 短期挑战只存服务端密钥计算的摘要，客户领用即清除；确认后不保留临时记录。
CREATE TABLE circle_link_request (
    id uuid PRIMARY KEY,
    issuer_id uuid NOT NULL,
    pilot_id uuid NOT NULL UNIQUE,
    pilot_sid uuid NOT NULL,
    pilot_version integer NOT NULL,
    pilot_organization_id uuid NOT NULL,
    code_hash bytea UNIQUE,
    customer_id uuid UNIQUE,
    customer_sid uuid,
    customer_version integer,
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '5 minutes',
    CHECK (pilot_id <> customer_id),
    CHECK ((code_hash IS NOT NULL AND octet_length(code_hash) = 32
             AND customer_id IS NULL AND customer_sid IS NULL AND customer_version IS NULL)
        OR (code_hash IS NULL AND customer_id IS NOT NULL AND customer_sid IS NOT NULL AND customer_version IS NOT NULL))
);
CREATE INDEX circle_link_request_expiry ON circle_link_request(expires_at);

CREATE TABLE circle_link_attempt (
    account_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('CODE','ACCEPT')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX circle_link_attempt_by_actor ON circle_link_attempt(account_id,action,created_at);
CREATE INDEX circle_link_attempt_expiry ON circle_link_attempt(created_at);

-- 不在审计中留存关联码、授权标识、会话标识或个人资料。
CREATE TABLE circle_link_event (
    id uuid PRIMARY KEY,
    link_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('CONFIRM','UNLINK')),
    actor_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX circle_link_events ON circle_link_event(link_id,created_at);
