-- Safe care. Additive only. Existing rows are not updated, deleted, or re-stamped.
-- New columns are nullable and have no default, so an older app can still insert.
-- Not applied from the app. Paste into the SQL editor. Safe to run again.
-- Do not re-run 20261205180000_water_troughs.sql or 20261205234500_invites_never_expire.sql.

alter table public.tasks add column if not exists chore_type text;
alter table public.completions add column if not exists result text;
alter table public.invites add column if not exists role text;
alter table public.invites add column if not exists label text;
alter table public.invites add column if not exists revoked_at timestamptz;
alter table public.invites add column if not exists created_by uuid;

-- Helpers and sitters can still check off chores, add photos, and add chores
-- and appointments. Changing an animal, a feed line, or a meal pick is the owner's.
create or replace function public.reject_member_care_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  bid uuid;
begin
  if auth.uid() is null then
    return new;
  end if;
  bid := new.barn_id;
  if public.is_owner(bid) then
    return new;
  end if;
  if exists (
    select 1 from public.barns
    where id = bid and owner_id = auth.uid()
  ) then
    return new;
  end if;
  raise exception 'Only the barn owner can change animal care';
end;
$$;

revoke all on function public.reject_member_care_write() from public;
revoke all on function public.reject_member_care_write() from anon;
revoke all on function public.reject_member_care_write() from authenticated;

do $$
begin
  if to_regclass('public.animals') is not null
     and not exists (
       select 1 from pg_trigger
       where tgname = 'animals_owner_care' and tgrelid = 'public.animals'::regclass
     ) then
    create trigger animals_owner_care
      before insert or update on public.animals
      for each row execute function public.reject_member_care_write();
  end if;
  if to_regclass('public.feed_lines') is not null
     and not exists (
       select 1 from pg_trigger
       where tgname = 'feed_lines_owner_care' and tgrelid = 'public.feed_lines'::regclass
     ) then
    create trigger feed_lines_owner_care
      before insert or update on public.feed_lines
      for each row execute function public.reject_member_care_write();
  end if;
  if to_regclass('public.animal_feedings') is not null
     and not exists (
       select 1 from pg_trigger
       where tgname = 'animal_feedings_owner_care' and tgrelid = 'public.animal_feedings'::regclass
     ) then
    create trigger animal_feedings_owner_care
      before insert or update on public.animal_feedings
      for each row execute function public.reject_member_care_write();
  end if;
end $$;

-- New invites stay open until the owner turns them off. Same open-ended
-- expiry as the invite that never expires. This does not touch old rows.
create or replace function public.create_invite(p_barn uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  code text;
begin
  if not public.is_owner(p_barn) then
    raise exception 'Only the owner can invite someone';
  end if;
  code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  insert into public.invites (barn_id, code_hash, expires_at, role, created_by)
  values (p_barn, public.token_hash(code), 'infinity'::timestamptz, 'helper', auth.uid());
  return code;
end;
$$;

revoke all on function public.create_invite(uuid) from public;
revoke all on function public.create_invite(uuid) from anon;
grant execute on function public.create_invite(uuid) to authenticated;

-- Turning an invite off records when, and closes it. Called only for that code.
create or replace function public.revoke_invite(p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invites%rowtype;
begin
  select * into inv from public.invites
  where code_hash = public.token_hash(p_code)
    and accepted_by is null
    and revoked_at is null
    and expires_at > now();
  if inv.id is null then
    return;
  end if;
  if not public.is_owner(inv.barn_id) then
    raise exception 'Only the owner can turn off an invite';
  end if;
  update public.invites
    set expires_at = now(), revoked_at = now()
    where id = inv.id;
end;
$$;

revoke all on function public.revoke_invite(text) from public;
revoke all on function public.revoke_invite(text) from anon;
grant execute on function public.revoke_invite(text) to authenticated;
