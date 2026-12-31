-- 个人和在职飞手分别使用独立的圈内标识。此迁移不导入存量用户、作品或原型数据。
CREATE TABLE circle_profile (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL,
    identity_kind text NOT NULL CHECK (identity_kind IN ('CUSTOMER','PILOT')),
    name varchar(20) NOT NULL DEFAULT '社区用户',
    avatar_url text NOT NULL DEFAULT '',
    bio varchar(200) NOT NULL DEFAULT '',
    city_code varchar(16) NOT NULL DEFAULT '',
    skills text[] NOT NULL DEFAULT '{}' CHECK (cardinality(skills) <= 8),
    equipment varchar(100) NOT NULL DEFAULT '',
    works text[] NOT NULL DEFAULT '{}' CHECK (cardinality(works) <= 6),
    public_confirmed boolean NOT NULL DEFAULT false,
    banned boolean NOT NULL DEFAULT false,
    ban_reason text NOT NULL DEFAULT '',
    version integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (account_id,identity_kind)
);

CREATE TABLE circle_category (
    code varchar(20) PRIMARY KEY,
    label varchar(30) NOT NULL UNIQUE,
    enabled boolean NOT NULL DEFAULT true,
    sort_order integer NOT NULL,
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO circle_category(code,label,sort_order) VALUES
    ('SHARE','飞友分享',10),('PROJECT','找项目',20),('PILOT','找飞手',30),('EQUIPMENT','找设备',40),
    ('TRANSFER','设备转让',50),('TECH','技术交流',60),('TRAINING','培训交流',70),('PARTNER','资源合作',80);

CREATE TABLE circle_post (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES circle_profile,
    category varchar(20) NOT NULL REFERENCES circle_category,
    city_code varchar(16) NOT NULL,
    title varchar(60) NOT NULL CHECK (btrim(title)<>''),
    body varchar(2000) NOT NULL CHECK (btrim(body)<>''),
    budget varchar(60) NOT NULL DEFAULT '',
    work_time varchar(60) NOT NULL DEFAULT '',
    images text[] NOT NULL DEFAULT '{}' CHECK (cardinality(images)<=9),
    video text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PUBLISHED','REJECTED','CLOSED','HIDDEN','DELETED','EXPIRED')),
    expires_at timestamptz,
    pinned boolean NOT NULL DEFAULT false,
    recommended boolean NOT NULL DEFAULT false,
    reason text NOT NULL DEFAULT '',
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX circle_visible ON circle_post(pinned DESC,created_at DESC,id) WHERE status='PUBLISHED';
CREATE INDEX circle_by_owner ON circle_post(owner_id,created_at DESC);
CREATE INDEX circle_review ON circle_post(status,updated_at DESC);

CREATE TABLE circle_comment (
    id uuid PRIMARY KEY,
    post_id uuid NOT NULL REFERENCES circle_post,
    owner_id uuid NOT NULL REFERENCES circle_profile,
    body varchar(500) NOT NULL CHECK (btrim(body)<>''),
    parent_id uuid,
    hidden boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(post_id,id),
    FOREIGN KEY(post_id,parent_id) REFERENCES circle_comment(post_id,id)
);
CREATE INDEX circle_replies ON circle_comment(post_id,created_at,id) WHERE NOT hidden;
CREATE INDEX circle_rate ON circle_comment(owner_id,created_at DESC);

-- 关系启用时存在一行，撤销后移除该关系，不影响原始帖子或其他模块的关注记录。
CREATE TABLE circle_edge (
    owner_id uuid NOT NULL REFERENCES circle_profile,
    kind text NOT NULL CHECK (kind IN ('LIKE','FAVORITE','FOLLOW','BLOCK')),
    target_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(owner_id,kind,target_id),
    CHECK (kind IN ('LIKE','FAVORITE') OR owner_id<>target_id)
);
CREATE INDEX circle_target ON circle_edge(target_id,kind,owner_id);

CREATE TABLE circle_report (
    id uuid PRIMARY KEY,
    reporter_id uuid NOT NULL REFERENCES circle_profile,
    target_id uuid NOT NULL REFERENCES circle_profile CHECK (target_id<>reporter_id),
    target_type text NOT NULL CHECK (target_type IN ('POST','COMMENT','USER')),
    post_id uuid REFERENCES circle_post,
    comment_id uuid,
    excerpt text NOT NULL,
    reason varchar(200) NOT NULL CHECK (btrim(reason)<>''),
    status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED')),
    resolution text NOT NULL DEFAULT '',
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY(post_id,comment_id) REFERENCES circle_comment(post_id,id),
    CHECK ((target_type='USER')=(post_id IS NULL) AND (target_type='COMMENT')=(comment_id IS NOT NULL))
);
CREATE UNIQUE INDEX circle_open_report ON circle_report(reporter_id,target_type,coalesce(comment_id,post_id,target_id)) WHERE status='OPEN';
CREATE INDEX circle_report_queue ON circle_report(status,created_at DESC);

-- 只追加的审计与幂等凭据不保存请求中的账号或资料正文。
CREATE TABLE circle_ops_change (
    id uuid PRIMARY KEY,
    actor_id uuid NOT NULL,
    actor_name text NOT NULL DEFAULT '',
    action text NOT NULL,
    target_id text NOT NULL,
    reason text NOT NULL DEFAULT '',
    version integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX circle_history ON circle_ops_change(target_id,created_at DESC);
CREATE TABLE circle_command (
    owner_id uuid NOT NULL REFERENCES circle_profile,
    request_id uuid NOT NULL,
    command text NOT NULL CHECK (command IN ('SAVE','COMMENT')),
    fingerprint text NOT NULL,
    result_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(owner_id,request_id)
);
CREATE INDEX circle_command_rate ON circle_command(owner_id,command,created_at DESC);

-- 媒体必须通过应用鉴权读取。上传后不可就地覆盖。
CREATE TABLE circle_media (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL,
    is_pilot boolean NOT NULL,
    data bytea NOT NULL,
    mime_type text NOT NULL DEFAULT 'image/jpeg',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX circle_media_owner ON circle_media(account_id,is_pilot,created_at DESC);
