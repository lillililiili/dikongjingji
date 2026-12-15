-- 儿童规则单独换版。历史两份协议的确认记录不推定为同意儿童规则。
CREATE TABLE account_child_privacy_acceptance (
    account_id uuid NOT NULL REFERENCES identity_user(id) ON DELETE CASCADE,
    agreement_id uuid NOT NULL REFERENCES platform_agreement(id),
    accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id, agreement_id)
);
