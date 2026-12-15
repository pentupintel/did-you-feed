-- One username space for the whole app. Owners and helpers can not share a name, in any barn.
-- family_logins and owner_logins each already have a unique index on lower(username).
-- This adds the missing check ACROSS the two tables. Nothing here changes existing rows.

create or replace function public.username_in_use(p_username text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.family_logins
                  where lower(username) = lower(trim(p_username)) and disabled_at is null)
      or exists (select 1 from public.owner_logins
                  where lower(username) = lower(trim(p_username)));
$$;

revoke all on function public.username_in_use(text) from public, anon, authenticated;
grant execute on function public.username_in_use(text) to service_role;

create or replace function public.guard_username_across_tables()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.username is null then
    return new;
  end if;
  if tg_table_name = 'family_logins' then
    if new.disabled_at is not null then return new; end if;
    if exists (select 1 from public.owner_logins where lower(username) = lower(new.username)) then
      raise exception 'username taken' using errcode = '23505';
    end if;
  else
    if exists (select 1 from public.family_logins
                where lower(username) = lower(new.username) and disabled_at is null) then
      raise exception 'username taken' using errcode = '23505';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists family_logins_username_guard on public.family_logins;
create trigger family_logins_username_guard
  before insert or update of username, disabled_at on public.family_logins
  for each row execute function public.guard_username_across_tables();

drop trigger if exists owner_logins_username_guard on public.owner_logins;
create trigger owner_logins_username_guard
  before insert or update of username on public.owner_logins
  for each row execute function public.guard_username_across_tables();
