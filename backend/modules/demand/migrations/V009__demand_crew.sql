-- 圈内来源和普通预约、商品详情询价相互独立，原需求均保持原流程。
ALTER TABLE demand
    ADD COLUMN circle_post_id uuid,
    ADD COLUMN circle_pilot_profile_id uuid;

-- 根安排决定尚未排期的作业。已创建的每个飞行任务或巡检批次独立保存主飞手及版本。
CREATE TABLE demand_crew (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    demand_id uuid NOT NULL REFERENCES demand(id),
    provider_id uuid NOT NULL REFERENCES identity_organization(id),
    pilot_id uuid NOT NULL REFERENCES identity_user(id),
    candidate_id uuid REFERENCES identity_user(id),
    task_kind text NOT NULL DEFAULT 'DEMAND' CHECK (task_kind IN ('DEMAND','FLIGHT','VISIT')),
    task_id uuid,
    status text NOT NULL DEFAULT 'WAIT' CHECK (status IN ('WAIT','OK','CHANGE','REVIEW')),
    requested integer NOT NULL CHECK (requested BETWEEN 1 AND 50),
    team varchar(200) NOT NULL DEFAULT '',
    reason varchar(200) NOT NULL DEFAULT '',
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((task_kind='DEMAND')=(task_id IS NULL)),
    CHECK ((status='CHANGE')=(candidate_id IS NOT NULL)),
    CHECK (candidate_id<>pilot_id),
    CHECK (task_kind='DEMAND' OR status<>'WAIT')
);
CREATE UNIQUE INDEX demand_crew_root ON demand_crew(demand_id) WHERE task_id IS NULL;
CREATE UNIQUE INDEX demand_crew_task ON demand_crew(task_id) WHERE task_id IS NOT NULL;
CREATE INDEX demand_crew_pilot ON demand_crew(pilot_id,updated_at DESC,id);
CREATE INDEX demand_crew_provider ON demand_crew(provider_id,status,updated_at DESC,id);
CREATE INDEX demand_crew_demand ON demand_crew(demand_id,status,updated_at DESC,id);

-- 每次成功动作及通知同事务写入。重试按操作者、请求键与摘要核验。
CREATE TABLE demand_crew_event (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    crew_id uuid NOT NULL REFERENCES demand_crew(id),
    actor_id uuid NOT NULL REFERENCES identity_user(id),
    request_id uuid NOT NULL,
    request_hash varchar(64) NOT NULL,
    action text NOT NULL CHECK (action IN ('confirm','team','review','propose','accept','reject','unavailable','expired')),
    from_version integer NOT NULL CHECK (from_version>0),
    previous_pilot_id uuid NOT NULL REFERENCES identity_user(id),
    next_pilot_id uuid REFERENCES identity_user(id),
    text varchar(500) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (actor_id,request_id),
    UNIQUE (crew_id,from_version)
);
