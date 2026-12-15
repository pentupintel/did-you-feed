-- Recovery codes for barn owners who signed up with a username and no email.
-- Paste once into the SQL editor. Safe to run again.
-- The app cannot read or write these tables. The service role stores a bcrypt
-- hash only. The code itself is shown once and is never saved here.

create table if not exists public.recovery_codes (
  user_id uuid primary key,
  code_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.recovery_attempts (
  id bigint generated always as identity primary key,
  username text not null,
  ip text not null,
  created_at timestamptz not null default now()
);

create index if not exists recovery_attempts_username_time
  on public.recovery_attempts (username, created_at desc);

create index if not exists recovery_attempts_ip_time
  on public.recovery_attempts (ip, created_at desc);

alter table public.recovery_codes enable row level security;
alter table public.recovery_attempts enable row level security;
alter table public.recovery_codes force row level security;
alter table public.recovery_attempts force row level security;

revoke all on table public.recovery_codes from public;
revoke all on table public.recovery_codes from anon;
revoke all on table public.recovery_codes from authenticated;
revoke all on table public.recovery_attempts from public;
revoke all on table public.recovery_attempts from anon;
revoke all on table public.recovery_attempts from authenticated;

grant all on table public.recovery_codes to service_role;
grant all on table public.recovery_attempts to service_role;
grant usage, select on sequence public.recovery_attempts_id_seq to service_role;
