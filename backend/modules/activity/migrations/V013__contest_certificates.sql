-- Immutable award and template versions. Revocation retains the original number.
create table activity_contest_certificate (
  id uuid primary key, activity_id uuid not null references activity(id),
  entry_id uuid references activity_contest_entry(id), result_version integer not null,
  member_index integer not null, number varchar(40) unique not null,
  holder uuid references identity_user(id), issuer uuid not null references identity_user(id),
  card jsonb not null, printing jsonb not null, claim_code varchar(12) unique,
  batch_id uuid not null, issued_at timestamptz not null default now(), claimed_at timestamptz,
  revoked_at timestamptz, revoked_by uuid references identity_user(id), reason varchar(300),
  unique(entry_id,result_version,member_index), unique(issuer,batch_id,member_index),
  check (claim_code is null or (holder is null and entry_id is null and revoked_at is null))
);
create index contest_certificate_holder on activity_contest_certificate(holder,issued_at);
create index contest_certificate_activity on activity_contest_certificate(activity_id,issued_at);
create table activity_contest_claim_attempt (
    account_id uuid primary key references identity_user(id), starts_at timestamptz not null, tries integer not null
);
