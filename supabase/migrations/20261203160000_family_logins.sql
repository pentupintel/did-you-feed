-- Family logins the barn owner creates. Paste once into the SQL editor. Safe to run again.
-- The password lives in Auth. This table only records the login. Rows are never deleted.
-- A username becomes keegan.<barnshort>@users.didyoufeed.com inside the edge function.
-- resolve_family_username returns that address and nothing else.

create table if not exists public.family_logins (
  id uuid primary key default gen_random_uuid(),
  barn_id uuid not null references public.barns (id) on delete cascade,
  user_id uuid not null,
  name text not null,
  username text,
  email text not null unique,
  created_at timestamptz not null default now(),
  disabled_at timestamptz,
  password_chosen_at timestamptz
);

create unique index if not exists family_logins_username
  on public.family_logins (lower(username))
  where username is not null and disabled_at is null;

create index if not exists family_logins_barn on public.family_logins (barn_id, created_at);

alter table public.family_logins enable row level security;

drop policy if exists family_logins_owner_read on public.family_logins;
create policy family_logins_owner_read on public.family_logins
  for select to authenticated
  using (public.is_owner(barn_id));

revoke all on table public.family_logins from public;
revoke all on table public.family_logins from anon;
revoke insert, update, delete on table public.family_logins from authenticated;
grant select on table public.family_logins to authenticated;

create or replace function public.resolve_family_username(p_username text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  clean text;
  found text;
begin
  clean := lower(btrim(coalesce(p_username, '')));
  if clean !~ '^[a-z0-9](?:[a-z0-9._-]{0,30}[a-z0-9])?$' or length(clean) < 2 then
    return null;
  end if;
  select email into found
  from public.family_logins
  where lower(username) = clean
    and disabled_at is null
  limit 1;
  return found;
end;
$$;

create or replace function public.family_password_prompt()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.family_logins
    where user_id = auth.uid()
      and disabled_at is null
      and password_chosen_at is null
  );
$$;

create or replace function public.settle_family_password()
returns void
language sql
security definer
set search_path = public
as $$
  update public.family_logins
  set password_chosen_at = now()
  where user_id = auth.uid()
    and disabled_at is null
    and password_chosen_at is null;
$$;

revoke all on function public.resolve_family_username(text) from public;
revoke all on function public.family_password_prompt() from public;
revoke all on function public.settle_family_password() from public;
grant execute on function public.resolve_family_username(text) to anon, authenticated;
grant execute on function public.family_password_prompt() to authenticated;
grant execute on function public.settle_family_password() to authenticated;
