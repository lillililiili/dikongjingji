-- 1. 新增机构管理员角色（与 PROVIDER_OPERATOR 叠加使用，保留日常业务模块对 PROVIDER_OPERATOR 的兼容）
INSERT INTO identity_role (role_code, role_name, scope_type)
VALUES ('PROVIDER_ADMIN', '机构管理员', 'ORGANIZATION')
ON CONFLICT (role_code) DO NOTHING;

-- 2. 存量经营机构在用操作员平滑回填为机构管理员（升级后权限不降级）
INSERT INTO identity_user_role (user_id, role_id, organization_id, valid_from)
SELECT ur.user_id, admin_role.id, ur.organization_id, now()
FROM identity_user_role ur
JOIN identity_role op_role ON op_role.id = ur.role_id AND op_role.role_code = 'PROVIDER_OPERATOR'
JOIN identity_organization org ON org.id = ur.organization_id AND org.organization_type = 'PROVIDER'
CROSS JOIN identity_role admin_role
WHERE admin_role.role_code = 'PROVIDER_ADMIN'
  AND (ur.valid_until IS NULL OR ur.valid_until > now())
ON CONFLICT (user_id, role_id, COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid))
DO UPDATE SET valid_until = NULL
 WHERE identity_user_role.valid_until IS NOT NULL;

-- 3. 机构成员表增加乐观锁版本号与软删除时间（对齐飞手 V021 removed_at）
ALTER TABLE identity_organization_member
    ADD COLUMN version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
    ADD COLUMN removed_at timestamptz;

CREATE INDEX idx_identity_org_member_org_active
    ON identity_organization_member (organization_id, member_status)
    WHERE removed_at IS NULL;

-- 4. 工作台员工写操作幂等记录表（对齐飞手 V018 identity_pilot_command）
CREATE TABLE identity_staff_command (
    actor_id uuid NOT NULL REFERENCES identity_user(id) ON DELETE RESTRICT,
    command_key uuid NOT NULL,
    command_hash char(64) NOT NULL,
    resource_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (actor_id, command_key)
);

-- 5. 机构操作记录放宽动作约束，记录工作台员工管理动作
ALTER TABLE identity_organization_operation DROP CONSTRAINT identity_organization_operation_action_check;
ALTER TABLE identity_organization_operation ADD CONSTRAINT identity_organization_operation_action_check CHECK (action IN (
    'CREATE','QUALIFICATION_SUBMIT','QUALIFICATION_APPROVE','QUALIFICATION_REJECT','ATTACHMENT_ADD','ATTACHMENT_REMOVE',
    'ACCOUNT_CREATE','ROLES_CHANGE','PROVIDER_PROFILE_OPEN','SIGNUP','QUALIFICATION_DRAFT','QUALIFICATION_WITHDRAW',
    'QUALIFICATION_CHANGE','PROCUREMENT_OPEN','PROCUREMENT_MEMBER','OPERATING_OPEN','BUSINESS_APPLY','BUSINESS_APPROVE',
    'BUSINESS_REJECT','BUSINESS_OPEN','STAFF_CREATE','STAFF_EDIT','STAFF_STATUS','STAFF_PASSWORD_RESET','STAFF_DELETE'));
