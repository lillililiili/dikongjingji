-- 合作意向不写入机构、资格、在职或账号权限表。保留各版展示内容及当时的授权依据。
CREATE TABLE partner_resource (
    id uuid NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    name varchar(40) NOT NULL,
    kind text NOT NULL CHECK (kind IN ('品牌推广','渠道合作','培训机构合作')),
    city_code varchar(16) NOT NULL,
    summary varchar(160) NOT NULL,
    proof varchar(180) NOT NULL,
    expires date,
    status text NOT NULL CHECK (status IN ('草稿','已上架','已下架','已删除')),
    actor_id uuid NOT NULL,
    updated timestamptz NOT NULL DEFAULT clock_timestamp(),
    confirmed_at timestamptz,
    superseded_at timestamptz,
    PRIMARY KEY(id, version),
    CHECK (status <> '已上架' OR
        (btrim(proof)<>'' AND btrim(summary)<>'' AND expires IS NOT NULL AND confirmed_at IS NOT NULL))
);
CREATE UNIQUE INDEX partner_current ON partner_resource(id) WHERE superseded_at IS NULL;
CREATE INDEX partner_area ON partner_resource(city_code,updated DESC) WHERE status='已上架' AND superseded_at IS NULL;

CREATE TABLE partner_request (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL,
    command_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('城市合伙人','品牌推广','渠道合作','培训机构合作')),
    city_code varchar(16) NOT NULL,
    city_name varchar(100) NOT NULL,
    resource_id uuid,
    resource_version integer,
    contact_ciphertext text NOT NULL,
    phone_ciphertext text NOT NULL,
    company_ciphertext text NOT NULL,
    intro_ciphertext text NOT NULL,
    consent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated timestamptz NOT NULL DEFAULT clock_timestamp(),
    status text NOT NULL DEFAULT '提交申请' CHECK (status IN ('提交申请','已补充','跟进中','待补充','初审通过','暂不合作')),
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    FOREIGN KEY(resource_id,resource_version) REFERENCES partner_resource(id,version) MATCH FULL,
    UNIQUE(owner_id,command_id)
);
CREATE UNIQUE INDEX partner_active ON partner_request(owner_id,kind,city_code,coalesce(resource_id::text,''))
    WHERE status NOT IN ('初审通过','暂不合作');
CREATE INDEX partner_mine ON partner_request(owner_id,updated DESC,id);
CREATE INDEX partner_queue ON partner_request(updated DESC,id);

CREATE TABLE partner_progress (
    request_id uuid NOT NULL REFERENCES partner_request,
    version integer NOT NULL CHECK (version > 0),
    status text NOT NULL CHECK (status IN ('提交申请','已补充','跟进中','待补充','初审通过','暂不合作')),
    actor_id uuid NOT NULL,
    actor_name varchar(160) NOT NULL,
    reply_ciphertext text NOT NULL,
    note_ciphertext text NOT NULL,
    updated timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(request_id,version)
);
