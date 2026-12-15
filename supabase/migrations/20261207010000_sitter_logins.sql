-- Sitters are barn logins with an optional end. Paste once. Not run from the app.
-- Do not re-run 20261205180000_water_troughs.sql or 20261205234500_invites_never_expire.sql.
-- Existing sitter links are left as they are. This file does not create or delete them.

alter table public.members drop constraint if exists members_role_check;
alter table public.members
  add constraint members_role_check check (role in ('owner', 'helper', 'sitter'));

alter table public.members
  add column if not exists ends_at timestamptz;

alter table public.family_logins
  add column if not exists kind text not null default 'helper';

alter table public.family_logins drop constraint if exists family_logins_kind_check;
alter table public.family_logins
  add constraint family_logins_kind_check check (kind in ('helper', 'sitter'));

alter table public.family_logins
  add column if not exists ends_on date;

-- A sitter whose end instant has passed is no longer a member. Owners and helpers are unchanged.
create or replace function public.is_member(bid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.barn_id = bid
      and m.user_id = auth.uid()
      and m.removed_at is null
      and (m.ends_at is null or m.ends_at > now())
  );
$$;

-- The ended sitter can still read this one line. They cannot read the barn through is_member.
create or replace function public.my_ended_sitting()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'barn', b.name,
    'endedOn', to_char((m.ends_at at time zone coalesce(nullif(btrim(b.timezone), ''), 'America/New_York'))::date, 'FMMonth FMDD, YYYY')
  )
  from public.members m
  join public.barns b on b.id = m.barn_id
  where m.user_id = auth.uid()
    and m.role = 'sitter'
    and m.removed_at is null
    and m.ends_at is not null
    and m.ends_at <= now()
    and not exists (
      select 1 from public.members live
      where live.user_id = auth.uid()
        and live.removed_at is null
        and (live.ends_at is null or live.ends_at > now())
    )
  limit 1;
$$;

revoke all on function public.my_ended_sitting() from public;
revoke all on function public.my_ended_sitting() from anon;
grant execute on function public.my_ended_sitting() to authenticated;
