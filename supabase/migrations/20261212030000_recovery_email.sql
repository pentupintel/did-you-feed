-- A private email for helpers, sitters and username owners.
-- The sign-in address (name@users.didyoufeed.com) never changes, so signing in with a username keeps working.
-- The recovery address lives in its own table. Row security is on and there are no policies,
-- so the app can not read or write it directly. Only the two functions below (for the signed-in
-- person) and the request-password-reset edge function (service role) touch it.

create table if not exists public.login_recovery_emails (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null check (length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reset_sent_at timestamptz
);

create index if not exists login_recovery_emails_email on public.login_recovery_emails (lower(email));

alter table public.login_recovery_emails enable row level security;
revoke all on public.login_recovery_emails from anon, authenticated;

create or replace function public.my_recovery_email()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select email from public.login_recovery_emails where user_id = auth.uid();
$$;

create or replace function public.set_my_recovery_email(p_email text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  clean text := lower(btrim(coalesce(p_email, '')));
begin
  if auth.uid() is null then
    return false;
  end if;
  if length(clean) > 254
     or clean !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     or clean like '%@users.didyoufeed.com'
     or clean like '%@users.didyoufeed.invalid' then
    return false;
  end if;
  insert into public.login_recovery_emails (user_id, email)
  values (auth.uid(), clean)
  on conflict (user_id) do update
    set email = excluded.email, updated_at = now(), reset_sent_at = null;
  return true;
end;
$$;

revoke all on function public.my_recovery_email() from public, anon;
revoke all on function public.set_my_recovery_email(text) from public, anon;
grant execute on function public.my_recovery_email() to authenticated;
grant execute on function public.set_my_recovery_email(text) to authenticated;
