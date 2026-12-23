-- 经营身份按机构授权。采购成员和账号的岗位仍由原有表管理。
CREATE TABLE identity_business_identity (
    organization_id uuid NOT NULL REFERENCES identity_organization(id) ON DELETE RESTRICT,
    kind varchar(32) NOT NULL CHECK (kind IN ('MERCHANT','SERVICE_PROVIDER','ACTIVITY_ORGANIZER','VENUE_OPERATOR')),
    status varchar(16) NOT NULL CHECK (status IN ('PENDING','ACTIVE','REJECTED')),
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    reason varchar(200),
    initial_request boolean NOT NULL DEFAULT false,
    last_action varchar(16) NOT NULL CHECK (last_action IN ('APPLY','APPROVE','REJECT','OPEN','MIGRATE')),
    changed_by uuid REFERENCES identity_user(id) ON DELETE RESTRICT,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, kind),
    CHECK ((status = 'REJECTED') = (reason IS NOT NULL)),
    CHECK (last_action = 'MIGRATE' OR changed_by IS NOT NULL)
);
CREATE INDEX idx_identity_business_review ON identity_business_identity(status, kind, organization_id);
ALTER TABLE identity_organization_operation DROP CONSTRAINT identity_organization_operation_action_check;
ALTER TABLE identity_organization_operation ADD CHECK (action IN (
    'CREATE','QUALIFICATION_SUBMIT','QUALIFICATION_APPROVE','QUALIFICATION_REJECT','ATTACHMENT_ADD','ATTACHMENT_REMOVE',
    'ACCOUNT_CREATE','ROLES_CHANGE','PROVIDER_PROFILE_OPEN','SIGNUP','QUALIFICATION_DRAFT','QUALIFICATION_WITHDRAW',
    'QUALIFICATION_CHANGE','PROCUREMENT_OPEN','PROCUREMENT_MEMBER','OPERATING_OPEN','BUSINESS_APPLY','BUSINESS_APPROVE','BUSINESS_REJECT','BUSINESS_OPEN'));

-- 升级库从历史经营事实一次性回填。空库先迁移身份模块，其他模块的表可能还未创建。
-- 原本禁止上架、尚未通过资质的历史记录仅提交申请，不能靠旧草稿直接开通。
-- 旧版资质通过自动生成 inspection_provider_profile，单独存在时不能证明经营服务。
DO $$
DECLARE evidence record;
BEGIN
    FOR evidence IN SELECT * FROM (VALUES
        ('MERCHANT', 'mall_offer', 'merchant_id'),
        ('MERCHANT', 'mall_product', 'owner_organization_id'),
        ('MERCHANT', 'mall_merchant_profile', 'organization_id'),
        ('MERCHANT', 'mall_merchant_profile_submission', 'organization_id'),
        ('MERCHANT', 'rental_order', 'merchant_id'),
        ('MERCHANT', 'course', 'organization_id'),
        ('SERVICE_PROVIDER', 'inspection_service', 'provider_id'),
        ('SERVICE_PROVIDER', 'inspection_service_order', 'provider_id'),
        ('SERVICE_PROVIDER', 'service_order', 'provider_id'),
        ('SERVICE_PROVIDER', 'pro_service', 'provider_id'),
        ('SERVICE_PROVIDER', 'pro_provider_profile', 'provider_id'),
        ('SERVICE_PROVIDER', 'identity_provider_pilot', 'organization_id'),
        ('SERVICE_PROVIDER', 'demand_quote', 'provider_id'),
        ('ACTIVITY_ORGANIZER', 'activity', 'organizer_id'),
        ('ACTIVITY_ORGANIZER', 'activity', 'co_organizer_id'),
        ('VENUE_OPERATOR', 'venue', 'operator_id')
    ) AS sources(kind, relation_name, column_name)
    LOOP
        IF EXISTS (SELECT 1 FROM pg_attribute
                   WHERE attrelid = to_regclass(evidence.relation_name)
                     AND attname = evidence.column_name AND NOT attisdropped) THEN
            EXECUTE format('INSERT INTO identity_business_identity(organization_id,kind,status,last_action)
                SELECT DISTINCT org.id, $1,
                       CASE WHEN org.listing_suspended AND org.qualification_reviewed_at IS NULL
                            THEN ''PENDING'' ELSE ''ACTIVE'' END, ''MIGRATE'' FROM %I src
                JOIN identity_organization org ON org.id = src.%I
                WHERE org.organization_type = ''PROVIDER'' ON CONFLICT DO NOTHING',
                evidence.relation_name, evidence.column_name) USING evidence.kind;
        END IF;
    END LOOP;
END $$;
