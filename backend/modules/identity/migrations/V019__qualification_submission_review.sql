-- Drafts may be incomplete. A submitted revision and its attachments are frozen until a decision or withdrawal.
ALTER TABLE identity_organization_qualification
    ALTER COLUMN subject_name DROP NOT NULL,
    ALTER COLUMN license_number DROP NOT NULL,
    ALTER COLUMN submitted_at DROP NOT NULL,
    ALTER COLUMN submitted_by DROP NOT NULL,
    DROP CONSTRAINT identity_organization_qualification_status_check,
    DROP CONSTRAINT identity_organization_qualification_license_number_check,
    DROP CONSTRAINT ck_identity_qualification_review,
    ADD CHECK (status IN ('NOT_SUBMITTED', 'SUBMITTED', 'APPROVED', 'REJECTED')),
    ADD CHECK (status = 'NOT_SUBMITTED' OR
        (subject_name IS NOT NULL AND btrim(subject_name) <> '' AND license_number IS NOT NULL
         AND license_number ~ '^[0-9A-HJ-NPQRTUWXY]{18}$' AND submitted_by IS NOT NULL AND submitted_at IS NOT NULL)),
    ADD CHECK ((status IN ('APPROVED','REJECTED')) = (reviewed_at IS NOT NULL)
        AND (reviewed_at IS NULL) = (reviewed_by IS NULL));

ALTER TABLE identity_organization_attachment ADD COLUMN purpose varchar(20) NOT NULL DEFAULT 'LEGACY'
    CHECK (purpose IN ('BUSINESS_LICENSE','SUPPORTING','LEGACY'));

CREATE TABLE identity_qualification_editor (
    organization_id uuid NOT NULL REFERENCES identity_organization(id),
    account_id uuid NOT NULL REFERENCES identity_user(id),
    active boolean NOT NULL DEFAULT true,
    PRIMARY KEY (organization_id, account_id)
);

-- Append-only evidence includes the actual file references even when the working copy changes later.
CREATE TABLE identity_qualification_history (
    organization_id uuid NOT NULL REFERENCES identity_organization(id),
    version integer NOT NULL,
    event varchar(24) NOT NULL,
    actor_name varchar(80),
    occurred_at timestamptz NOT NULL,
    materials jsonb NOT NULL,
    PRIMARY KEY (organization_id, version)
);

CREATE FUNCTION identity_record_qualification(p_org uuid, p_event varchar, p_actor uuid, p_at timestamptz)
RETURNS integer LANGUAGE sql AS $$
    INSERT INTO identity_qualification_history (organization_id, version, event, actor_name, occurred_at, materials)
    SELECT q.organization_id, q.version, p_event, u.display_name, p_at,
        jsonb_build_object('subjectName',q.subject_name,'licenseNumber',q.license_number,
          'businessScope',q.business_scope,'qualificationNote',q.qualification_note,'reason',q.reject_reason,
          'submittedBy',q.submitted_by,'submittedAt',q.submitted_at,'reviewedBy',q.reviewed_by,
          'attachments',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',a.id,'name',a.file_name,
            'purpose',a.purpose,'sha256',a.sha256) ORDER BY a.id) FROM identity_organization_attachment a
            WHERE a.organization_id=p_org AND a.removed_at IS NULL),'[]'::jsonb))
    FROM identity_organization_qualification q LEFT JOIN identity_user u ON u.id=p_actor
    WHERE q.organization_id=p_org RETURNING 1
$$;

SELECT identity_record_qualification(organization_id,status,coalesce(reviewed_by,submitted_by),
    coalesce(reviewed_at,submitted_at)) FROM identity_organization_qualification;

-- Missing evidence returns to draft without discarding text. Historic files retain their original metadata.
UPDATE identity_organization_qualification SET status='NOT_SUBMITTED', submitted_at=NULL, submitted_by=NULL,
    version=version+1, updated_at=now() WHERE status='SUBMITTED' AND NOT EXISTS (
    SELECT 1 FROM identity_organization_attachment a
    WHERE a.organization_id=identity_organization_qualification.organization_id AND a.removed_at IS NULL);
-- Preserve the queued applications with existing files, including their submitter and file contributors.
INSERT INTO identity_qualification_editor(organization_id,account_id)
SELECT q.organization_id, q.submitted_by FROM identity_organization_qualification q WHERE q.status='SUBMITTED'
UNION SELECT q.organization_id,a.uploaded_by FROM identity_organization_qualification q
JOIN identity_organization_attachment a ON a.organization_id=q.organization_id AND a.removed_at IS NULL
WHERE q.status='SUBMITTED';

ALTER TABLE identity_organization_operation DROP CONSTRAINT identity_organization_operation_action_check;
ALTER TABLE identity_organization_operation ADD CHECK (action IN (
    'CREATE','QUALIFICATION_SUBMIT','QUALIFICATION_APPROVE','QUALIFICATION_REJECT','ATTACHMENT_ADD','ATTACHMENT_REMOVE',
    'ACCOUNT_CREATE','ROLES_CHANGE','PROVIDER_PROFILE_OPEN','SIGNUP','QUALIFICATION_DRAFT','QUALIFICATION_WITHDRAW',
    'QUALIFICATION_CHANGE'));
