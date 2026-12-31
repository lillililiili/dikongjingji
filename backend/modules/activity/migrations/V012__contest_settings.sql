-- A null size is the original workflow, including every existing contest.
alter table activity add column contest_size smallint,
    add constraint ck_contest_form check (contest_size is null or (
      contest_size between 1 and 20 and type='CONTEST' and price_mode='FREE'
      and not waitlist_allowed and min_age is null and max_age is null
    ));
create table activity_contest (
    activity_id uuid primary key references activity(id),
    assets uuid[] not null default '{}',
    spec jsonb not null check (jsonb_typeof(spec)='object'),
    revision integer not null default 1,
    operator_id uuid not null references identity_user(id),
    updated_at timestamptz not null default now()
);
create table activity_contest_file (
    id uuid primary key, operator_id uuid not null references identity_user(id),
    media_type varchar(24) not null, storage_key varchar(120), document bytea,
    created_at timestamptz not null default now(),
    check ((document is null) <> (storage_key is null)),
    check (document is null or octet_length(document) between 8 and 6291456)
);
create table activity_contest_entry (
    id uuid primary key, activity_id uuid not null references activity(id),
    session_id uuid not null references activity_session(id), account_id uuid not null references identity_user(id),
    status varchar(16) not null check (status in ('REVIEW','RETURNED','APPROVED','CHECKED','PUBLISHED','CANCELLED')),
    version integer not null default 1, revision integer not null, notice_version integer not null,
    seats integer not null check (seats between 1 and 20),
    team varchar(60) not null, group_name varchar(32) not null, region varchar(32) not null,
    people jsonb not null check (jsonb_array_length(people)=seats),
    guardian_confirmed boolean not null default false,
    consent_at timestamptz not null, code varchar(32) unique, reason varchar(300),
    court varchar(120), slot varchar(16), present jsonb, score varchar(100), award varchar(32),
    reviewed_at timestamptz, checked_at timestamptz, published_at timestamptz,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index contest_personal on activity_contest_entry(account_id,created_at desc);
create index contest_roster on activity_contest_entry(activity_id,session_id,status);
create unique index contest_team on activity_contest_entry(session_id,lower(team))
    where status <> 'CANCELLED' and team <> '';
create table activity_contest_log (
    actor_id uuid not null references identity_user(id), request_id uuid not null,
    activity_id uuid not null references activity(id), entry_id uuid, action varchar(20) not null,
    version integer not null, detail jsonb not null default '{}',
    created_at timestamptz not null default now(), primary key(actor_id,request_id)
);
create index contest_history on activity_contest_log(activity_id,created_at);
