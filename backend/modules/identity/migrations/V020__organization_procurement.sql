-- The legal entity keeps its ID when it adds or closes a business capability.
ALTER TABLE identity_organization ADD COLUMN credit_code varchar(18)
    CHECK (credit_code ~ '^[0-9A-HJ-NPQRTUWXY]{18}$');
CREATE UNIQUE INDEX uq_identity_organization_credit ON identity_organization(credit_code)
    WHERE credit_code IS NOT NULL;

-- Preserve the original create payload for idempotent retries after a buyer adds operating capability.
ALTER TABLE identity_organization ADD COLUMN ops_initial_type varchar(24);
UPDATE identity_organization SET ops_initial_type = organization_type WHERE ops_create_key IS NOT NULL;

-- An unresolved legacy match blocks a second registration but never grants membership.
CREATE INDEX idx_identity_qualification_license ON identity_organization_qualification(license_number);
CREATE VIEW identity_organization_credit_candidate AS
    SELECT id AS organization_id, credit_code FROM identity_organization WHERE credit_code IS NOT NULL
    UNION
    SELECT organization_id, license_number FROM identity_organization_qualification
        WHERE license_number ~ '^[0-9A-HJ-NPQRTUWXY]{18}$'
    UNION
    SELECT organization_id, credit_code FROM identity_enterprise;

-- Only copy an unambiguous code already used by procurement or an approved qualification.
-- Leave disagreements, drafts and historic duplicates for the operator. Preserve all old order and member IDs.
WITH candidates AS (SELECT * FROM identity_organization_credit_candidate),
trusted AS (
    SELECT organization_id, credit_code FROM identity_enterprise WHERE status = 'ACTIVE'
    UNION
    SELECT organization_id, license_number FROM identity_organization_qualification WHERE status = 'APPROVED'
)
UPDATE identity_organization o SET credit_code = t.credit_code FROM trusted t
WHERE o.id = t.organization_id AND NOT EXISTS (
    SELECT 1 FROM candidates c WHERE
        (c.credit_code = t.credit_code AND c.organization_id != t.organization_id)
        OR (c.organization_id = t.organization_id AND c.credit_code != t.credit_code));

ALTER TABLE identity_organization_operation DROP CONSTRAINT identity_organization_operation_action_check;
ALTER TABLE identity_organization_operation ADD CHECK (action IN (
    'CREATE','QUALIFICATION_SUBMIT','QUALIFICATION_APPROVE','QUALIFICATION_REJECT','ATTACHMENT_ADD','ATTACHMENT_REMOVE',
    'ACCOUNT_CREATE','ROLES_CHANGE','PROVIDER_PROFILE_OPEN','SIGNUP','QUALIFICATION_DRAFT','QUALIFICATION_WITHDRAW',
    'QUALIFICATION_CHANGE','PROCUREMENT_OPEN','PROCUREMENT_MEMBER','OPERATING_OPEN'));
