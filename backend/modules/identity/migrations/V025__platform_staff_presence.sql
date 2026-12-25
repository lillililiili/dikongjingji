-- 将第 4 类人群「平台内部人员（平台运营 PLATFORM_OPERATOR / 平台客服 PLATFORM_SUPPORT）」纳入在线活跃时长采集与统计

-- 1. 原始秒级流水表增加 PLATFORM_STAFF 身份分桶（无外部机构作用域，scope_organization_id IS NULL）
ALTER TABLE identity_presence_session
    DROP CONSTRAINT IF EXISTS identity_presence_session_identity_kind_check,
    DROP CONSTRAINT IF EXISTS ck_presence_scope_required,
    ADD CONSTRAINT identity_presence_session_identity_kind_check
        CHECK (identity_kind IN (
            'CUSTOMER_PERSONAL', 'CUSTOMER_ENTERPRISE', 'ORG_STAFF', 'ORG_PILOT', 'PLATFORM_STAFF'
        )),
    ADD CONSTRAINT ck_presence_scope_required
        CHECK ((identity_kind IN ('CUSTOMER_PERSONAL', 'PLATFORM_STAFF')) = (scope_organization_id IS NULL));

-- 2. 按日预聚合去重表同步放开 PLATFORM_STAFF
ALTER TABLE identity_presence_daily
    DROP CONSTRAINT IF EXISTS identity_presence_daily_identity_kind_check,
    DROP CONSTRAINT IF EXISTS ck_presence_daily_scope,
    ADD CONSTRAINT identity_presence_daily_identity_kind_check
        CHECK (identity_kind IN (
            'CUSTOMER_PERSONAL', 'CUSTOMER_ENTERPRISE', 'ORG_STAFF', 'ORG_PILOT', 'PLATFORM_STAFF'
        )),
    ADD CONSTRAINT ck_presence_daily_scope
        CHECK ((identity_kind IN ('CUSTOMER_PERSONAL', 'PLATFORM_STAFF')) = (scope_organization_id IS NULL));

-- 3. 累计总时长表同步放开 PLATFORM_STAFF
ALTER TABLE identity_presence_total
    DROP CONSTRAINT IF EXISTS identity_presence_total_identity_kind_check,
    DROP CONSTRAINT IF EXISTS ck_presence_total_scope,
    ADD CONSTRAINT identity_presence_total_identity_kind_check
        CHECK (identity_kind IN (
            'CUSTOMER_PERSONAL', 'CUSTOMER_ENTERPRISE', 'ORG_STAFF', 'ORG_PILOT', 'PLATFORM_STAFF'
        )),
    ADD CONSTRAINT ck_presence_total_scope
        CHECK ((identity_kind IN ('CUSTOMER_PERSONAL', 'PLATFORM_STAFF')) = (scope_organization_id IS NULL));
