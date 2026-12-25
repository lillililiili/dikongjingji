-- 在线活跃时长统计（永久秒级流水 + 按北京时间自然日并集去重汇总 + 身份累计总时长）

-- 1. 每次上下线原始秒级流水（永久保留）
CREATE TABLE identity_presence_session (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES identity_user(id) ON DELETE RESTRICT,
    identity_kind varchar(24) NOT NULL
        CHECK (identity_kind IN ('CUSTOMER_PERSONAL', 'CUSTOMER_ENTERPRISE', 'ORG_STAFF', 'ORG_PILOT')),
    scope_organization_id uuid REFERENCES identity_organization(id) ON DELETE RESTRICT,
    scope_key uuid GENERATED ALWAYS AS (
        COALESCE(scope_organization_id, '00000000-0000-0000-0000-000000000000'::uuid)
    ) STORED,
    terminal varchar(24) NOT NULL
        CHECK (terminal IN (
            'CUSTOMER_ANDROID', 'CUSTOMER_IOS', 'CUSTOMER_H5',
            'ADMIN_WEB',
            'PILOT_ANDROID', 'PILOT_IOS', 'PILOT_H5'
        )),
    client_instance_id varchar(64) NOT NULL,
    login_session_id uuid,
    status varchar(16) NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
    started_at timestamptz NOT NULL,
    last_signal_at timestamptz NOT NULL,
    ended_at timestamptz NOT NULL,
    duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
    end_reason varchar(24)
        CHECK (end_reason IS NULL OR end_reason IN (
            'FOREGROUND_LEAVE', 'IDLE_TIMEOUT', 'LOGOUT',
            'IDENTITY_SWITCH', 'SESSION_REVOKED', 'HEARTBEAT_EXPIRED'
        )),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_presence_scope_required
        CHECK ((identity_kind = 'CUSTOMER_PERSONAL') = (scope_organization_id IS NULL)),
    CONSTRAINT ck_presence_time_order
        CHECK (ended_at >= started_at AND last_signal_at >= started_at),
    CONSTRAINT ck_presence_closed_reason
        CHECK ((status = 'CLOSED') = (end_reason IS NOT NULL))
);

-- 同一账号、同一终端实例、同一身份同时最多一条 OPEN 会话
CREATE UNIQUE INDEX uq_identity_presence_open_instance
    ON identity_presence_session (user_id, client_instance_id, identity_kind, scope_key)
    WHERE status = 'OPEN';

-- 供心跳超时巡检器快速扫描未关闭会话
CREATE INDEX idx_identity_presence_open_signal
    ON identity_presence_session (last_signal_at)
    WHERE status = 'OPEN';

-- 供登录会话撤销或退出登录时快速截断
CREATE INDEX idx_identity_presence_open_login_session
    ON identity_presence_session (user_id, login_session_id)
    WHERE status = 'OPEN';

-- 供当日区间并集重算及单人上下线流水倒序分页查询
CREATE INDEX idx_identity_presence_user_timeline
    ON identity_presence_session (user_id, identity_kind, scope_key, started_at DESC, ended_at DESC);

-- 2. 按北京时间自然日预聚合的去重日表（永久保留）
CREATE TABLE identity_presence_daily (
    user_id uuid NOT NULL REFERENCES identity_user(id) ON DELETE RESTRICT,
    identity_kind varchar(24) NOT NULL
        CHECK (identity_kind IN ('CUSTOMER_PERSONAL', 'CUSTOMER_ENTERPRISE', 'ORG_STAFF', 'ORG_PILOT')),
    scope_organization_id uuid REFERENCES identity_organization(id) ON DELETE RESTRICT,
    scope_key uuid NOT NULL,
    stat_date date NOT NULL,
    active_seconds integer NOT NULL CHECK (active_seconds >= 0 AND active_seconds <= 86400),
    session_count integer NOT NULL DEFAULT 1 CHECK (session_count >= 0),
    last_active_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, identity_kind, scope_key, stat_date),
    CONSTRAINT ck_presence_daily_scope
        CHECK ((identity_kind = 'CUSTOMER_PERSONAL') = (scope_organization_id IS NULL))
);

CREATE INDEX idx_identity_presence_daily_kind_date
    ON identity_presence_daily (identity_kind, stat_date, scope_key);

CREATE INDEX idx_identity_presence_daily_org_date
    ON identity_presence_daily (scope_organization_id, identity_kind, stat_date)
    WHERE scope_organization_id IS NOT NULL;

-- 3. 按身份维度的累计总时长表（永久保留，O(1) 读取累计总秒数与最近活跃时刻）
CREATE TABLE identity_presence_total (
    user_id uuid NOT NULL REFERENCES identity_user(id) ON DELETE RESTRICT,
    identity_kind varchar(24) NOT NULL
        CHECK (identity_kind IN ('CUSTOMER_PERSONAL', 'CUSTOMER_ENTERPRISE', 'ORG_STAFF', 'ORG_PILOT')),
    scope_organization_id uuid REFERENCES identity_organization(id) ON DELETE RESTRICT,
    scope_key uuid NOT NULL,
    total_seconds bigint NOT NULL DEFAULT 0 CHECK (total_seconds >= 0),
    last_active_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, identity_kind, scope_key),
    CONSTRAINT ck_presence_total_scope
        CHECK ((identity_kind = 'CUSTOMER_PERSONAL') = (scope_organization_id IS NULL))
);

CREATE INDEX idx_identity_presence_total_kind_seconds
    ON identity_presence_total (identity_kind, total_seconds DESC);

CREATE INDEX idx_identity_presence_total_org
    ON identity_presence_total (scope_organization_id, identity_kind)
    WHERE scope_organization_id IS NOT NULL;
