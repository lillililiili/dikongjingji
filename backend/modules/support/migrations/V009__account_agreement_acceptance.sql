CREATE TABLE account_agreement_acceptance (
    account_id uuid NOT NULL REFERENCES identity_user(id) ON DELETE CASCADE,
    user_agreement_id uuid NOT NULL REFERENCES platform_agreement(id),
    privacy_policy_id uuid NOT NULL REFERENCES platform_agreement(id),
    accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id, user_agreement_id, privacy_policy_id)
);
