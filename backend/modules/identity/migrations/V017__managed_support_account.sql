-- Only explicitly provisioned support accounts may be managed here.
CREATE TABLE identity_managed_support_account (
    user_id uuid PRIMARY KEY REFERENCES identity_user(id),
    organization_id uuid NOT NULL REFERENCES identity_organization(id),
    created_by uuid NOT NULL REFERENCES identity_user(id),
    create_key uuid NOT NULL,
    request_signature char(64) NOT NULL,
    UNIQUE (created_by, create_key)
);
