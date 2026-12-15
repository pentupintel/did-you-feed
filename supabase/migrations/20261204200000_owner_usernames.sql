-- Owner sign-up by username. Paste once into the SQL editor. Safe to run again.
-- Auth still stores an email. With no email, that address is username@users.didyoufeed.invalid
-- and nothing is sent there. A real email added later is what password reset uses.
-- Usernames are unique ignoring case. Rows are not deleted here.

create table if not exists public.owner_logins (
  user_id uuid primary key,
  username text not null,
  email text,
  created_at timestamptz not null default now()
);

create unique index if not exists owner_logins_username
  on public.owner_logins (lower(username));

alter table public.owner_logins enable row level security;

drop policy if exists owner_logins_own_read on public.owner_logins;
create policy owner_logins_own_read on public.owner_logins
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists owner_logins_own_update on public.owner_logins;
create policy owner_logins_own_update on public.owner_logins
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on table public.owner_logins from public;
revoke all on table public.owner_logins from anon;
revoke insert, delete on table public.owner_logins from authenticated;
grant select, update on table public.owner_logins to authenticated;

create or replace function public.guard_owner_login()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is distinct from old.user_id or new.username is distinct from old.username then
    raise exception 'The username cannot be changed';
  end if;
  return new;
end;
$$;

drop trigger if exists owner_logins_guard on public.owner_logins;
create trigger owner_logins_guard
  before update on public.owner_logins
  for each row
  execute function public.guard_owner_login();

-- Sign-in looks the username up and gets the Auth email (synthetic or a real one added later).
create or replace function public.resolve_owner_username(p_username text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  clean text;
  found uuid;
  mailbox text;
begin
  clean := lower(btrim(coalesce(p_username, '')));
  if clean !~ '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$' then
    return null;
  end if;
  select user_id into found
  from public.owner_logins
  where lower(username) = clean
  limit 1;
  if found is null then
    return null;
  end if;
  select email into mailbox from auth.users where id = found;
  return mailbox;
end;
$$;

revoke all on function public.resolve_owner_username(text) from public;
grant execute on function public.resolve_owner_username(text) to anon, authenticated;
